import test from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { newKey, seal, open, sealJSON, openJSON, keyFromSignature, sealingMessage, isBox } from "../core/sealing.mjs";
import { makeTerms, commitment, checkCondition } from "../core/terms.mjs";

test("a box opens only with its key and its context", async () => {
  const a = await newKey(), b = await newKey();
  const box = await seal(a.publicKey, "task-terms:0123456789abcdef", "secret source");
  assert.ok(isBox(box));
  assert.equal(new TextDecoder().decode(await open(a, "task-terms:0123456789abcdef", box)), "secret source");
  await assert.rejects(open(a, "exploit:0123456789abcdef:1", box), /did not open/);
  await assert.rejects(open(b, "task-terms:0123456789abcdef", box), /another key/);
  await assert.rejects(open(b, "task-terms:0123456789abcdef", { ...box, to: b.publicKey }), /did not open/);
  const tampered = { ...box, ct: Buffer.from(Buffer.from(box.ct, "base64").map((x, i) => (i === 3 ? x ^ 1 : x))).toString("base64") };
  await assert.rejects(open(a, "task-terms:0123456789abcdef", tampered), /did not open/);
  assert.ok(!JSON.stringify(box).includes("secret"));
});

test("the sealing key from a wallet signature is the same every time", async () => {
  const w = ethers.Wallet.createRandom();
  const msg = sealingMessage("Inquest", "localhost:3700", w.address);
  const k1 = await keyFromSignature(await w.signMessage(msg));
  const k2 = await keyFromSignature(await w.signMessage(msg));
  assert.equal(k1.publicKey, k2.publicKey);
  const box = await sealJSON(k1.publicKey, "verdict:0123456789abcdef:2", { ok: true });
  assert.deepEqual(await openJSON(k2, "verdict:0123456789abcdef:2", box), { ok: true });
});

test("terms commitment is salted and order-independent", () => {
  const src = "contract Scenario { function target() external view returns (address) { return address(this); } }";
  const t1 = makeTerms({ source: src, condition: { template: "funds-leave", asset: { kind: "eth" } } });
  const t2 = makeTerms({ source: src, condition: { template: "funds-leave", asset: { kind: "eth" } } });
  assert.notEqual(commitment(t1), commitment(t2)); // different salts
  const reordered = Object.fromEntries(Object.entries(t1).reverse());
  assert.equal(commitment(t1), commitment(reordered));
  assert.equal(checkCondition({ template: "invariant", left: "a()", op: ">", right: "b()" }), "op must be >=, <= or ==");
  assert.equal(checkCondition({ template: "role-taken", view: "owner(); selfdestruct" }), "view must look like owner()");
});
