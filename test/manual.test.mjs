// Manual payout mode (no escrow): approve starts the task, a true verdict waits as "checking", and the owner's USDG
// transfer is recorded only once the chain shows it went to the worker for at least the bounty. A deadline with no
// true verdict ends the task.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ethers } from "ethers";
import { art, devNode, DEV_KEYS } from "./helpers.mjs";
import { createArbiter } from "../arbiter/arbiter.mjs";
import { keyFromSeed } from "../core/sealing.mjs";
import { createApp } from "../server.mjs";
import { Client } from "../sdk/client.mjs";

const run = promisify(execFile);
const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const fx = (n, f) => fs.readFileSync(new URL(`../fixtures/${n}/${f}`, import.meta.url), "utf8");
const listen = (handler) => new Promise((ok) => { const s = http.createServer(handler).listen(0, "127.0.0.1", () => ok(s)); });

test("manual payouts", { timeout: 240_000 }, async (t) => {
  const { rpcUrl, provider } = await devNode(t);
  const owner = new ethers.NonceManager(new ethers.Wallet(DEV_KEYS[0], provider));
  const [requester, worker, arbWallet] = DEV_KEYS.slice(1, 4).map((k) => new ethers.Wallet(k, provider));
  const a = art("MockUSDG");
  const usdg = await new ethers.ContractFactory(a.abi, a.bytecode, owner).deploy();
  await usdg.waitForDeployment();
  await (await usdg.mint(await owner.getAddress(), 100_000_000n)).wait();

  const box = await keyFromSeed(ethers.getBytes(ethers.id("arbiter seed")));
  const arb = createArbiter({ keys: { box, wallet: arbWallet }, chainId: 4663, escrow: null, provider: null, relay: false });
  const token = "t".repeat(32);
  const arbSrv = await listen(async (req, res) => {
    const send = (c, o) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url === "/v1/info") return send(200, arb.info());
    if (req.headers.authorization !== "Bearer " + token) return send(401, { error: "unauthorized" });
    let s = ""; for await (const d of req) s += d;
    try { send(200, await (req.url === "/v1/judge" ? arb.judge : arb.release)(JSON.parse(s))); } catch (e) { send(e.status || 500, { error: e.message }); }
  });
  t.after(() => arbSrv.close());

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "inquest-manual-"));
  let app;
  const appSrv = await listen((req, res) => app.handle(req, res));
  const base = `http://127.0.0.1:${appSrv.address().port}`;
  const opts = { origin: base, dataDir, arbiterUrl: `http://127.0.0.1:${arbSrv.address().port}`, arbiterToken: token, rpcUrl, escrow: "", usdg: await usdg.getAddress() };
  app = createApp(opts);
  t.after(() => { appSrv.close(); app.close(); });
  const cfg = await (await fetch(base + "/api/config")).json();
  assert.equal(cfg.payout, "manual");

  const R = await Client.connect({ base, wallet: requester });
  const W = await Client.connect({ base, wallet: worker });
  const W2 = await Client.connect({ base, wallet: ethers.Wallet.createRandom() });

  // approve starts the work: no lock step. Two hunters, each with its own sealed terms and attempts.
  const t1 = await R.post({ source: fx("reentrancy", "Vulnerable.sol"), condition: { template: "funds-leave", asset: { kind: "eth" } }, scenarioEth: "10", bountyUsdg: "10", maxAttempts: 3, summary: "Exploit check: a tip jar with deposits and withdrawals" });
  await W.request(t1.id);
  await R.approve(t1.id, worker.address);
  const v1 = (await R.task(t1.id)).task;
  assert.equal(v1.state, "working"); assert.equal(v1.payout, "manual"); assert.ok(v1.expiresAt > Date.now() / 1000);
  assert.ok((await W.terms(t1.id)).source.includes("contract TipJar"));
  // a second hunter joins while it runs, on the same deadline
  assert.ok((await W2.open()).some((t) => t.id === t1.id), "a running manual task stays on the open board");
  await W2.request(t1.id);
  await assert.rejects(W2.terms(t1.id), /not approved/);
  await R.approve(t1.id, W2.wallet.address);
  await assert.rejects(R.approve(t1.id, W2.wallet.address), /already approved/);
  assert.ok((await W2.terms(t1.id)).source.includes("contract TipJar"));
  const reqs = (await R.task(t1.id)).requests;
  assert.deepEqual(reqs.map((r) => r.approved), [true, true]);
  assert.equal((await R.task(t1.id)).task.hunters, 2);
  assert.equal((await R.task(t1.id)).task.expiresAt, v1.expiresAt);

  const noop = "// SPDX-License-Identifier: MIT\npragma solidity 0.8.24;\ncontract Exploit { function run(address) external {} }\n";
  assert.equal((await W.submit(t1.id, noop)).outcome, "condition-false");
  assert.equal((await W.task(t1.id)).you.attemptsLeft, 2);
  assert.equal((await W2.task(t1.id)).you.attemptsLeft, 3);
  const win = await W2.submit(t1.id, fx("reentrancy", "Exploit.sol"));
  assert.equal(win.outcome, "condition-true"); assert.equal(win.won, true);
  assert.equal((await R.task(t1.id)).task.state, "checking");
  assert.equal((await R.task(t1.id)).task.worker, W2.wallet.address);
  await assert.rejects(W.submit(t1.id, fx("reentrancy", "Exploit.sol")), /broke it first/);
  await assert.rejects(R.settle(t1.id), /paid in USDG/);
  await assert.rejects(R.refund(t1.id), /nothing was locked/);

  // the panel lists it, refuses a short payment, then records the full one
  const rec = async (...args) => { try { const r = await run(process.execPath, [path.join(ROOT, "scripts/record-payout.mjs"), ...args], { env: { ...process.env, DATA_DIR: dataDir, CHAIN_RPC_URL: rpcUrl, USDG_ADDRESS: await usdg.getAddress() } }); return JSON.parse(r.stdout); } catch (e) { return JSON.parse(e.stdout); } };
  const list = await rec("--list");
  assert.deepEqual(list.pending.map((p) => [p.id, p.worker, p.bountyUsdg]), [[t1.id, W2.wallet.address, "10"]]);
  // paying the hunter who lost is refused
  const loser = await (await usdg.connect(owner).transfer(worker.address, 10_000_000n)).wait();
  assert.match((await rec(t1.id, loser.hash)).error, /no USDG transfer to the worker/);
  const short = await (await usdg.connect(owner).transfer(W2.wallet.address, 4_000_000n)).wait();
  assert.match((await rec(t1.id, short.hash)).error, /sent 4\.0 USDG, the bounty is 10/);
  const other = await (await usdg.connect(owner).transfer(requester.address, 10_000_000n)).wait();
  assert.match((await rec(t1.id, other.hash)).error, /no USDG transfer to the worker/);
  const full = await (await usdg.connect(owner).transfer(W2.wallet.address, 10_000_000n)).wait();
  const ok = await rec(t1.id, full.hash);
  assert.equal(ok.ok, true); assert.equal(ok.usdg, "10.0");
  const paid = (await R.task(t1.id)).task;
  assert.equal(paid.state, "paid"); assert.equal(paid.releaseTx, full.hash);
  assert.match((await rec(t1.id, full.hash)).error, /already paid/);
  assert.equal((await rec("--list")).pending.length, 0);
  const s = await (await fetch(base + "/api/stats")).json();
  assert.equal(s.tasks.paid, 1); assert.equal(s.money.paidUsdg, "10.00");

  // two hunters submit a working exploit at the same moment: exactly one wins
  const t3 = await R.post({ source: fx("reentrancy", "Vulnerable.sol"), condition: { template: "funds-leave", asset: { kind: "eth" } }, scenarioEth: "10", bountyUsdg: "3", maxAttempts: 2, summary: "Exploit check: race" });
  await W.request(t3.id); await W2.request(t3.id); await R.approve(t3.id, worker.address); await R.approve(t3.id, W2.wallet.address);
  const both = await Promise.allSettled([W.submit(t3.id, fx("reentrancy", "Exploit.sol")), W2.submit(t3.id, fx("reentrancy", "Exploit.sol"))]);
  const wins = both.filter((x) => x.status === "fulfilled" && x.value.won);
  assert.equal(wins.length, 1, JSON.stringify(both.map((x) => x.status === "fulfilled" ? { won: x.value.won, late: x.value.late } : x.reason.message)));
  for (const x of both) if (!(x.status === "fulfilled" && x.value.won)) assert.ok(x.status === "rejected" ? /broke it first/.test(x.reason.message) : x.value.late);
  assert.equal((await R.task(t3.id)).task.state, "checking");

  // a started task whose deadline passes with no true verdict ends as exhausted
  const t2 = await R.post({ source: fx("open-owner", "Safe.sol"), condition: { template: "role-taken", view: "owner()" }, scenarioEth: "1", bountyUsdg: "5", maxAttempts: 2, deadlineHours: 24 });
  await W.request(t2.id); await R.approve(t2.id, worker.address);
  app.db.prepare("update tasks set expiry = ? where id = ?").run(Math.floor(Date.now() / 1000) - 1, t2.id);
  app.close(); app = createApp(opts); // a fresh process sweeps on its first request
  assert.equal((await R.task(t2.id)).task.state, "exhausted");
  await assert.rejects(W.submit(t2.id, noop), /exhausted/);
});
