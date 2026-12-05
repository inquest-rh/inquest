import test from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { chain } from "./helpers.mjs";
import { domainOf, signVerdict, dealId } from "../core/verdict.mjs";

test("escrow: lock, release on a signed verdict, refund after deadline + grace", async () => {
  const { signers, deploy, now, warp } = await chain();
  const [owner, payer, worker, treasury] = signers;
  const arbiter = ethers.Wallet.createRandom();
  const usdg = await deploy("MockUSDG");
  const escrow = await deploy("BountyEscrow", [await usdg.getAddress(), arbiter.address, treasury.address, 50, 50_000_000n, owner.address]);
  const E = await escrow.getAddress();
  await (await usdg.mint(payer.address, 200_000_000n)).wait();
  await (await usdg.connect(payer).approve(E, ethers.MaxUint256)).wait();
  const chainId = 4663;
  const terms = ethers.id("terms");

  // over the cap and too-short deadlines are refused
  await assert.rejects(escrow.connect(payer).lock(dealId("big"), worker.address, 50_000_001n, (await now()) + 86400, terms));
  await assert.rejects(escrow.connect(payer).lock(dealId("short"), worker.address, 1n, (await now()) + 60, terms));

  const id = dealId("t1");
  const expiry = (await now()) + 3 * 86400;
  await (await escrow.connect(payer).lock(id, worker.address, 10_000_000n, expiry, terms)).wait();
  assert.equal(await usdg.balanceOf(E), 10_000_000n);
  assert.equal(await usdg.balanceOf(treasury.address), 50_000n); // 0.5%
  await assert.rejects(escrow.connect(payer).lock(id, worker.address, 1n, expiry, terms)); // id reused

  const domain = domainOf(chainId, E);
  const v = { deal: id, attempt: 1, terms, payee: worker.address, outcome: 1, exploit: ethers.id("x") };
  // a verdict signed by someone else, or for other terms, or "false", does not release
  await assert.rejects(escrow.release(id, 1, v.exploit, await signVerdict(ethers.Wallet.createRandom(), domain, v)));
  await assert.rejects(escrow.release(id, 1, v.exploit, await signVerdict(arbiter, domain, { ...v, terms: ethers.id("other") })));
  await assert.rejects(escrow.release(id, 1, v.exploit, await signVerdict(arbiter, domain, { ...v, outcome: 0 })));
  await assert.rejects(escrow.connect(payer).refund(id)); // not due yet
  // anyone can submit the true verdict; it pays the fixed payee
  await (await escrow.connect(treasury).release(id, 1, v.exploit, await signVerdict(arbiter, domain, v))).wait();
  assert.equal(await usdg.balanceOf(worker.address), 10_000_000n);
  await assert.rejects(escrow.release(id, 1, v.exploit, await signVerdict(arbiter, domain, v))); // only once

  const id2 = dealId("t2");
  await (await escrow.connect(payer).lock(id2, worker.address, 5_000_000n, (await now()) + 86400 * 2, terms)).wait();
  await warp(86400 * 2 + 60);
  await assert.rejects(escrow.refund(id2)); // grace period
  await warp(86400);
  const before = await usdg.balanceOf(payer.address);
  await (await escrow.connect(worker).refund(id2)).wait(); // anyone can trigger, money goes to payer
  assert.equal(await usdg.balanceOf(payer.address), before + 5_000_000n);
  await assert.rejects(escrow.release(id2, 1, v.exploit, await signVerdict(arbiter, domain, { ...v, deal: id2 })));

  // only the owner changes the arbiter
  await assert.rejects(escrow.connect(payer).setArbiter(payer.address));
});
