import fs from "node:fs";
import { createRequire } from "node:module";
import { ethers } from "ethers";
const require = createRequire(import.meta.url);
process.env.HARDHAT_DISABLE_TELEMETRY_PROMPT = "true";

export const art = (n) => JSON.parse(fs.readFileSync(new URL(`../contracts/out/${n}.json`, import.meta.url)));

// An in-process Hardhat chain (chain id 4663) with ethers signers.
export async function chain() {
  const hre = require("hardhat");
  await hre.network.provider.request({ method: "hardhat_reset", params: [] });
  const provider = new ethers.BrowserProvider(hre.network.provider, { chainId: 4663, name: "rh-test" });
  provider.pollingInterval = 50;
  const signers = await Promise.all([0, 1, 2, 3].map((i) => provider.getSigner(i)));
  const deploy = async (name, args = [], from = signers[0]) => {
    const a = art(name);
    const c = await new ethers.ContractFactory(a.abi, a.bytecode, from).deploy(...args);
    await c.waitForDeployment();
    return c;
  };
  const rpc = (method, params = []) => hre.network.provider.request({ method, params });
  const now = async () => Number((await provider.getBlock("latest")).timestamp);
  const warp = async (s) => { await rpc("evm_increaseTime", [s]); await rpc("evm_mine"); };
  return { hre, provider, signers, deploy, rpc, now, warp };
}

// A separate `hardhat node` process (real-time clock) for tests that talk JSON-RPC over HTTP.
import { spawn } from "node:child_process";
import path from "node:path";
export const DEV_KEYS = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"];
export async function devNode(t) {
  const port = 8690 + Math.floor(Math.random() * 300);
  const node = spawn("npx", ["hardhat", "--config", "hardhat.dev.cjs", "node", "--port", String(port)], { cwd: path.resolve(new URL("..", import.meta.url).pathname), stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, HARDHAT_DISABLE_TELEMETRY_PROMPT: "true" } });
  t.after(() => { try { process.kill(-node.pid, "SIGKILL"); } catch { node.kill("SIGKILL"); } });
  await new Promise((ok, no) => { node.stdout.on("data", (d) => { if (String(d).includes("Started HTTP")) ok(); }); node.on("exit", () => no(new Error("hardhat node exited"))); });
  const rpcUrl = `http://127.0.0.1:${port}`;
  const provider = new ethers.JsonRpcProvider(rpcUrl, 4663, { staticNetwork: true });
  provider.pollingInterval = 100;
  return { rpcUrl, provider };
}
