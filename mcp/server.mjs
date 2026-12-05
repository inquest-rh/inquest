#!/usr/bin/env node
// MCP server (stdio, JSON-RPC 2.0, no dependencies beyond the engine) so an AI agent can work or post sealed tasks.
//   APP_URL       the app (default http://127.0.0.1:3700)
//   WALLET_KEY    the agent's wallet: signs in, derives the sealing key, signs x402 payments. Never printed.
//   CHAIN_RPC_URL needed only to lock a bounty or pay for a scan
//   SCAN_URL      the scan API (default http://127.0.0.1:3702)

import readline from "node:readline";
import { ethers } from "ethers";
import { Client } from "../sdk/client.mjs";
import { hunt } from "../worker/hunter.mjs";
import { payHeader } from "../scan/x402.mjs";

const env = process.env;
const APP = env.APP_URL || "http://127.0.0.1:3700";
const SCAN = env.SCAN_URL || "http://127.0.0.1:3702";
let client = null;
async function c() {
  if (client) return client;
  if (!env.WALLET_KEY) throw new Error("WALLET_KEY is not set for this MCP server");
  const provider = env.CHAIN_RPC_URL ? new ethers.JsonRpcProvider(env.CHAIN_RPC_URL, Number(env.CHAIN_ID || 4663), { staticNetwork: true }) : null;
  client = await Client.connect({ base: APP, wallet: new ethers.Wallet(env.WALLET_KEY, provider) });
  return client;
}

const S = (props, req = []) => ({ type: "object", properties: props, required: req, additionalProperties: false });
const id = { id: { type: "string", description: "Task id (16 hex characters)" } };
const condition = { type: "object", description: 'One of: {"template":"funds-leave","asset":{"kind":"eth"|"self"|"erc20","address"?}} · {"template":"role-taken","view":"owner()"} · {"template":"invariant","left":"totalAssets()","op":">=","right":"totalSupply()"}' };

const TOOLS = [
  { name: "arbiter_info", description: "The arbiter's public sealing key, verdict signer and mode (local or tdx). Check this before trusting it with code.", inputSchema: S({}), run: async () => (await fetch(APP + "/api/arbiter")).json() },
  { name: "tasks_open", description: "Open tasks: public summary, bounty, attempts and deadline only.", inputSchema: S({}), run: async () => (await (await fetch(APP + "/api/tasks?view=open")).json()).tasks },
  { name: "tasks_mine", description: "Tasks this wallet posted, and tasks it asked for or works on.", inputSchema: S({}), run: async () => ({ posted: await (await c()).mine(), work: await (await c()).work() }) },
  { name: "task_get", description: "One task as this wallet may see it.", inputSchema: S(id, ["id"]), run: async (a) => (await c()).task(a.id) },
  { name: "task_request", description: "Ask to work a task. The requester decides; the code is sealed to you only after they approve and lock the bounty.", inputSchema: S(id, ["id"]), run: async (a) => (await c()).request(a.id) },
  { name: "task_terms", description: "Open the sealed terms of a task you were approved for: the Solidity source and the condition.", inputSchema: S(id, ["id"]), run: async (a) => (await c()).terms(a.id) },
  { name: "hunt", description: "Run the Hunter locally on a task you were approved for. Uses no attempt. Returns an exploit only if it passed the same two-run check the arbiter uses.", inputSchema: S(id, ["id"]), run: async (a) => hunt(await (await c()).terms(a.id)) },
  { name: "task_submit", description: "Submit an exploit (Solidity, contract Exploit with run(address target)) sealed to the arbiter. Uses one attempt. A true verdict pays the bounty to this wallet.", inputSchema: S({ ...id, exploit: { type: "string" } }, ["id", "exploit"]), run: async (a) => (await c()).submit(a.id, a.exploit) },
  { name: "task_post", description: "Post a sealed task: your source (with a contract Scenario whose target() returns the contract to attack) and the condition that means broken. Sealed on this machine before upload.", inputSchema: S({ source: { type: "string" }, condition, bountyUsdg: { type: "string" }, scenarioEth: { type: "string" }, maxAttempts: { type: "integer" }, deadlineHours: { type: "integer" }, summary: { type: "string", description: "One public line. Do not name the project." } }, ["source", "condition", "bountyUsdg"]), run: async (a) => (await c()).post(a) },
  { name: "task_approve", description: "As the requester, approve a worker who asked: re-seals the terms to that worker's key.", inputSchema: S({ ...id, worker: { type: "string" } }, ["id", "worker"]), run: async (a) => (await c()).approve(a.id, a.worker) },
  { name: "task_lock", description: "As the requester, lock the bounty in escrow (two transactions from this wallet: approve USDG, lock). Needs CHAIN_RPC_URL and USDG plus gas.", inputSchema: S(id, ["id"]), run: async (a) => (await c()).lock(a.id) },
  { name: "task_run_details", description: "As the requester, open what the arbiter saw in each run.", inputSchema: S(id, ["id"]), run: async (a) => (await c()).runDetails(a.id) },
  { name: "scan", description: "Pay-per-call scan (x402, USDG): send a contract, get a checked exploit if the Hunter finds one. The source is sent readable, not sealed. maxUsdg caps what this call may pay.", inputSchema: S({ source: { type: "string" }, condition, maxUsdg: { type: "string" } }, ["source"]), run: async (a) => {
    const body = JSON.stringify({ source: a.source, condition: a.condition });
    const r1 = await fetch(SCAN + "/v1/scan", { method: "POST", headers: { "content-type": "application/json" }, body });
    if (r1.status !== 402) return r1.json();
    const offer = await r1.json();
    const cap = ethers.parseUnits(a.maxUsdg || "0.10", 6);
    if (BigInt(offer.accepts[0].amount) > cap) return { refused: `price ${ethers.formatUnits(offer.accepts[0].amount, 6)} USDG is over maxUsdg` };
    const r2 = await fetch(SCAN + "/v1/scan", { method: "POST", headers: { "content-type": "application/json", "payment-signature": await payHeader((await c()).wallet, offer) }, body });
    return r2.json();
  } }
];

const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  const reply = (result) => m.id !== undefined && out({ jsonrpc: "2.0", id: m.id, result });
  const error = (code, message) => m.id !== undefined && out({ jsonrpc: "2.0", id: m.id, error: { code, message } });
  if (m.method === "initialize") return reply({ protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "inquest", version: "0.1.0" } });
  if (m.method === "ping") return reply({});
  if (m.method === "tools/list") return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
  if (m.method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === m.params?.name);
    if (!tool) return error(-32602, "unknown tool");
    try { const r = await tool.run(m.params.arguments || {}); return reply({ content: [{ type: "text", text: JSON.stringify(r, null, 2) }] }); }
    catch (e) { return reply({ isError: true, content: [{ type: "text", text: e.message }] }); }
  }
  if (m.id !== undefined) error(-32601, "method not found");
});
