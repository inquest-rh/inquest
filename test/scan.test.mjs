import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { ethers } from "ethers";
import { art, devNode, DEV_KEYS } from "./helpers.mjs";
import { createScan } from "../scan/server.mjs";
import { payHeader } from "../scan/x402.mjs";

const BARE = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
contract Points {
    mapping(address => uint256) public balanceOf;
    address public owner = msg.sender;
    function mint(address to, uint256 a) external { balanceOf[to] += a; }
    function transfer(address to, uint256 a) external { balanceOf[msg.sender] -= a; balanceOf[to] += a; }
}`;
const SAFE = BARE.replace("function mint(address to, uint256 a) external {", "function mint(address to, uint256 a) external { require(msg.sender == owner, \"owner\");");

test("scan API: refuses before payment, takes an x402 payment, finds the bug", { timeout: 180_000 }, async (t) => {
  const { provider } = await devNode(t);
  const relayer = new ethers.NonceManager(new ethers.Wallet(DEV_KEYS[0], provider));
  const payer = new ethers.Wallet(DEV_KEYS[1], provider);
  const payTo = ethers.Wallet.createRandom().address;
  const a = art("MockUSDG");
  const usdg = await new ethers.ContractFactory(a.abi, a.bytecode, relayer).deploy();
  await usdg.waitForDeployment();
  await (await usdg.mint(payer.address, 1_000_000n)).wait();
  const scan = createScan({ provider, relayer, usdg: await usdg.getAddress(), payTo, price: 100_000n });
  const srv = await new Promise((ok) => { const s = http.createServer(scan.handle).listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${srv.address().port}/v1/scan`;
  const post = (body, headers = {}) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  // bad code: refused with 400, no payment asked
  assert.equal((await post({ source: "contract { nope" })).status, 400);
  // no payment: 402 with the offer in the header and the body
  const r1 = await post({ source: BARE });
  assert.equal(r1.status, 402);
  const offer = JSON.parse(Buffer.from(r1.headers.get("payment-required"), "base64").toString());
  assert.equal(offer.accepts[0].amount, "100000");
  assert.equal(offer.accepts[0].extra.name, "Global Dollar");
  // a payment to the wrong address is refused
  const bad = await payHeader(payer, { accepts: [{ ...offer.accepts[0], payTo: payer.address }] });
  assert.equal((await post({ source: BARE }, { "payment-signature": bad })).status, 402);
  // paid: settles on chain, then scans
  const h = await payHeader(payer, offer);
  const r2 = await post({ source: BARE }, { "payment-signature": h });
  const j = await r2.json();
  assert.equal(r2.status, 200, JSON.stringify(j));
  assert.equal(j.found, true);
  assert.deepEqual(j.condition, { template: "funds-leave", asset: { kind: "self" } });
  assert.ok(j.exploitSource.includes("contract Exploit "));
  assert.ok(j.notes[0].startsWith("No Scenario contract was given"));
  assert.equal(await usdg.balanceOf(payTo), 100_000n);
  // the same authorization cannot pay twice
  assert.equal((await post({ source: BARE }, { "payment-signature": h })).status, 402);
  // a safe contract: charged, nothing found, never called safe
  const r3 = await (await post({ source: SAFE }, { "payment-signature": await payHeader(payer, offer) })).json();
  assert.equal(r3.found, false);
  assert.match(r3.summary, /not a statement that the contract is safe/);
  assert.equal(await usdg.balanceOf(payTo), 200_000n);
});
