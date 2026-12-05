// Everything on one machine: a local chain 4663, test USDG + the escrow, the arbiter, the app, the scan API and the
// Hunter agent working the board.   node scripts/dev.mjs
// Uses Hardhat's public test accounts only (never real keys): #0 deployer/relayer, #1 requester, #2 Hunter, #3 arbiter.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { createArbiter } from "../arbiter/arbiter.mjs";
import { keyFromSeed } from "../core/sealing.mjs";
import { createApp } from "../server.mjs";
import { createScan } from "../scan/server.mjs";
import { Client } from "../sdk/client.mjs";
import { workOnce } from "../worker/agent.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEYS = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"];
const P = { chain: 8690, app: 3700, arbiter: 3701, scan: 3702 };
const art = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/out", n + ".json")));

const node = spawn("npx", ["hardhat", "--config", "hardhat.dev.cjs", "node", "--port", String(P.chain)], { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, HARDHAT_DISABLE_TELEMETRY_PROMPT: "true" } });
process.on("SIGINT", () => { node.kill(); process.exit(0); });
await new Promise((ok) => node.stdout.on("data", (d) => String(d).includes("Started HTTP") && ok()));
const rpcUrl = `http://127.0.0.1:${P.chain}`;
const provider = new ethers.JsonRpcProvider(rpcUrl, 4663, { staticNetwork: true });
provider.pollingInterval = 200;
const deployer = new ethers.NonceManager(new ethers.Wallet(KEYS[0], provider));
const [requester, hunterW, arbW] = KEYS.slice(1).map((k) => new ethers.Wallet(k, provider));
const dep = async (n, args) => { const a = art(n); const c = await new ethers.ContractFactory(a.abi, a.bytecode, deployer).deploy(...args); await c.waitForDeployment(); return c; };
const usdg = await dep("MockUSDG", []);
const escrow = await dep("BountyEscrow", [await usdg.getAddress(), arbW.address, await deployer.getAddress(), 50, 50_000_000n, await deployer.getAddress()]);
await (await usdg.mint(requester.address, 1_000_000_000n)).wait();
const E = await escrow.getAddress(), U = await usdg.getAddress();

const arb = createArbiter({ keys: { box: await keyFromSeed(ethers.getBytes(ethers.id("dev arbiter"))), wallet: arbW }, escrow: E, provider, relay: true, log: (m) => console.log("[arbiter]", m) });
const token = "dev-token-" + "x".repeat(24);
http.createServer(async (req, res) => {
  const send = (c, o) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.url === "/v1/info") return send(200, arb.info());
  if (req.headers.authorization !== "Bearer " + token) return send(401, { error: "unauthorized" });
  let s = ""; for await (const d of req) s += d;
  try { send(200, await (req.url === "/v1/judge" ? arb.judge : arb.release)(JSON.parse(s))); } catch (e) { send(e.status || 500, { error: e.message }); }
}).listen(P.arbiter, "127.0.0.1");

const base = `http://localhost:${P.app}`;
const app = createApp({ origin: base, dataDir: path.join(ROOT, "data", "dev"), arbiterUrl: `http://127.0.0.1:${P.arbiter}`, arbiterToken: token, rpcUrl, publicRpc: rpcUrl, escrow: E, usdg: U });
http.createServer(app.handle).listen(P.app, "127.0.0.1");
const scan = createScan({ provider, relayer: deployer, usdg: U, payTo: await deployer.getAddress(), origin: `http://127.0.0.1:${P.scan}` });
http.createServer(scan.handle).listen(P.scan, "127.0.0.1");

console.log(`
  app      ${base}          (API: /api/config, /api/tasks, /api/stats)
  arbiter  http://127.0.0.1:${P.arbiter}/v1/info
  scan     http://127.0.0.1:${P.scan}/v1
  chain    ${rpcUrl}  (id 4663)  USDG ${U}  escrow ${E}
  wallets  requester ${requester.address} (1000 test USDG) · hunter ${hunterW.address}
`);

const hunter = await Client.connect({ base, wallet: hunterW });
for (;;) {
  await workOnce(hunter, { log: (m) => console.log("[hunter]", m) }).catch((e) => console.log("[hunter]", e.message));
  await new Promise((r) => setTimeout(r, 10_000));
}
