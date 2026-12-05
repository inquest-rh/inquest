// Posts one sealed task to the dev stack as the test requester, approves the Hunter when it asks, locks, waits for payment.
import fs from "node:fs";
import { ethers } from "ethers";
import { Client } from "../sdk/client.mjs";
const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8690", 4663, { staticNetwork: true });
const R = await Client.connect({ base: "http://localhost:3700", wallet: new ethers.Wallet("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", provider) });
const name = process.argv[2] || "reentrancy";
const c = JSON.parse(fs.readFileSync(`fixtures/${name}/case.json`, "utf8"));
const t = await R.post({ source: fs.readFileSync(`fixtures/${name}/Vulnerable.sol`, "utf8"), condition: c.condition, scenarioEth: c.scenarioEth, bountyUsdg: "3" });
console.log("posted", t.id, t.summary);
for (let i = 0; i < 60; i++) {
  const v = await R.task(t.id);
  if (v.task.state === "requested") { await R.approve(t.id, v.requests[0].worker); await R.lock(t.id); console.log("approved + locked for", v.requests[0].worker); }
  if (["paid", "exhausted"].includes(v.task.state)) { console.log("final", v.task.state, v.task.releaseTx); console.log((await R.runDetails(t.id)).map((d) => `#${d.n} ${d.outcome} ${d.runs[0]?.before} -> ${d.runs[0]?.after}`).join("\n")); break; }
  await new Promise((r) => setTimeout(r, 3000));
}
