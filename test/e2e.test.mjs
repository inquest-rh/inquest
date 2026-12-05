// Full flow on a local chain 4663: post → request → approve → lock → false attempt → true attempt → paid,
// plus a second task that runs out of attempts and is refunded after the deadline.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { ethers } from "ethers";
import { art } from "./helpers.mjs";
import { createArbiter } from "../arbiter/arbiter.mjs";
import { keyFromSeed } from "../core/sealing.mjs";
import { createApp } from "../server.mjs";
import { Client } from "../sdk/client.mjs";
import { workOnce } from "../worker/agent.mjs";

const fx = (n, f) => fs.readFileSync(new URL(`../fixtures/${n}/${f}`, import.meta.url), "utf8");
const listen = (handler) => new Promise((ok) => { const s = http.createServer(handler).listen(0, "127.0.0.1", () => ok(s)); });

test("end to end on a local chain", { timeout: 240_000 }, async (t) => {
  const port = 8690 + Math.floor(Math.random() * 200);
  const node = spawn("npx", ["hardhat", "--config", "hardhat.dev.cjs", "node", "--port", String(port)], { cwd: path.resolve(new URL("..", import.meta.url).pathname), stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, HARDHAT_DISABLE_TELEMETRY_PROMPT: "true" } });
  t.after(() => { try { process.kill(-node.pid, "SIGKILL"); } catch { node.kill("SIGKILL"); } });
  await new Promise((ok, no) => { node.stdout.on("data", (d) => { if (String(d).includes("Started HTTP")) ok(); }); node.on("exit", () => no(new Error("hardhat node exited"))); });
  const rpcUrl = `http://127.0.0.1:${port}`;
  const provider = new ethers.JsonRpcProvider(rpcUrl, 4663, { staticNetwork: true });
  provider.pollingInterval = 100;
  const keys = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"];
  const nm = new ethers.NonceManager(new ethers.Wallet(keys[0], provider));
  const [deployer, requester, worker, arbWallet] = [nm, ...keys.slice(1).map((k) => new ethers.Wallet(k, provider))];
  const dep = async (n, args) => { const a = art(n); const c = await new ethers.ContractFactory(a.abi, a.bytecode, deployer).deploy(...args); await c.waitForDeployment(); return c; };

  const usdg = await dep("MockUSDG", []);
  const treasury = ethers.Wallet.createRandom().address;
  const escrow = await dep("BountyEscrow", [await usdg.getAddress(), arbWallet.address, treasury, 50, 50_000_000n, await deployer.getAddress()]);
  await (await usdg.mint(requester.address, 100_000_000n)).wait();

  const box = await keyFromSeed(ethers.getBytes(ethers.id("arbiter seed")));
  const arb = createArbiter({ keys: { box, wallet: arbWallet }, chainId: 4663, escrow: await escrow.getAddress(), provider, relay: true });
  const token = "t".repeat(32);
  const arbSrv = await listen(async (req, res) => {
    const send = (c, o) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url === "/v1/info") return send(200, arb.info());
    if (req.headers.authorization !== "Bearer " + token) return send(401, { error: "unauthorized" });
    let s = ""; for await (const d of req) s += d;
    try { send(200, await (req.url === "/v1/judge" ? arb.judge : arb.release)(JSON.parse(s))); } catch (e) { send(e.status || 500, { error: e.message }); }
  });
  t.after(() => arbSrv.close());

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "inquest-"));
  let app;
  const appSrv = await listen((req, res) => app.handle(req, res));
  const base = `http://127.0.0.1:${appSrv.address().port}`;
  app = createApp({ origin: base, dataDir, arbiterUrl: `http://127.0.0.1:${arbSrv.address().port}`, arbiterToken: token, rpcUrl, escrow: await escrow.getAddress(), usdg: await usdg.getAddress() });
  t.after(() => { appSrv.close(); app.close(); });

  const R = await Client.connect({ base, wallet: requester });
  const W = await Client.connect({ base, wallet: worker });
  assert.equal((await R.arbiter()).mode, "local");

  // ---- task 1: paid ----
  const t1 = await R.post({ source: fx("reentrancy", "Vulnerable.sol"), condition: { template: "funds-leave", asset: { kind: "eth" } }, scenarioEth: "10", bountyUsdg: "10", maxAttempts: 3, summary: "Exploit check: a tip jar with deposits" });
  assert.equal(t1.state, "open");
  // the server stores no readable source
  const rows = JSON.stringify(app.db.prepare("select * from tasks").all());
  assert.ok(!rows.includes("TipJar") && !rows.includes("pragma"));
  // a viewer sees no boxes
  const view = await (await fetch(`${base}/api/tasks/${t1.id}`)).json();
  assert.equal(view.role, "viewer"); assert.deepEqual(view.boxes, {});
  // the worker cannot read before approval
  await W.request(t1.id);
  await assert.rejects(W.terms(t1.id), /not approved/);
  await assert.rejects(W.submit(t1.id, "x"), /only the approved worker/);
  await R.approve(t1.id, worker.address);
  await R.lock(t1.id);
  assert.equal((await R.task(t1.id)).task.state, "working");
  const terms = await W.terms(t1.id);
  assert.ok(terms.source.includes("contract TipJar"));

  const noop = "// SPDX-License-Identifier: MIT\npragma solidity 0.8.24;\ncontract Exploit { function run(address) external {} }\n";
  const a1 = await W.submit(t1.id, noop);
  assert.equal(a1.outcome, "condition-false");
  const a2 = await W.submit(t1.id, fx("reentrancy", "Exploit.sol"));
  assert.equal(a2.outcome, "condition-true");
  assert.ok(a2.payout.tx, "the arbiter sent the release");
  assert.equal((await R.task(t1.id)).task.state, "paid");
  assert.equal(await usdg.balanceOf(worker.address), 10_000_000n);
  const details = await R.runDetails(t1.id);
  assert.equal(details.length, 2);
  assert.equal(details[1].runs.length, 2);
  assert.equal(details[1].runs[0].after, "20000000000000000000");

  // ---- task 2: attempts run out, refund after deadline + grace ----
  const t2 = await R.post({ source: fx("open-owner", "Safe.sol"), condition: { template: "role-taken", view: "owner()" }, scenarioEth: "1", bountyUsdg: "5", maxAttempts: 1, deadlineHours: 24 });
  await W.request(t2.id); await R.approve(t2.id, worker.address); await R.lock(t2.id);
  const b1 = await W.submit(t2.id, fx("open-owner", "Exploit.sol"));
  assert.equal(b1.outcome, "condition-false");
  assert.equal((await R.task(t2.id)).task.state, "exhausted");
  await assert.rejects(W.submit(t2.id, fx("open-owner", "Exploit.sol")), /exhausted/);
  assert.equal((await R.refund(t2.id)).due, false);
  await provider.send("evm_increaseTime", [24 * 3600 + 86400 + 60]); await provider.send("evm_mine", []);
  const before = await usdg.balanceOf(requester.address);
  await R.refund(t2.id);
  assert.equal((await R.task(t2.id)).task.state, "refunded");
  assert.equal(await usdg.balanceOf(requester.address), before + 5_000_000n);

  // ---- task 3: the Hunter agent asks, gets approved, finds the bug and is paid ----
  const t3 = await R.post({ source: fx("free-mint", "Vulnerable.sol"), condition: { template: "funds-leave", asset: { kind: "self" } }, scenarioEth: "0", bountyUsdg: "2", maxAttempts: 2 });
  const p1 = await workOnce(W);
  assert.ok(p1.requested.includes(t3.id));
  await R.approve(t3.id, worker.address); await R.lock(t3.id);
  const p2 = await workOnce(W);
  assert.deepEqual(p2.submitted.map((x) => [x.id, x.outcome]), [[t3.id, "condition-true"]]);
  assert.equal((await R.task(t3.id)).task.state, "paid");
  assert.equal((await R.task(t3.id)).task.attemptsUsed, 1);

  const s = await (await fetch(`${base}/api/stats`)).json();
  assert.equal(s.tasks.paid, 2); assert.equal(s.money.paidUsdg, "12.00"); assert.equal(s.tasks.refunded, 1);
});
