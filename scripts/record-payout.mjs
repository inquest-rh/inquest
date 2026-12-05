// Manual payouts (no escrow): list tasks whose verdict came back true and wait for payment, or record a payment.
// A payment is recorded only after the chain shows it: a successful transaction with a USDG Transfer to the task's
// worker of at least the bounty. Run on the server, next to the app's database.
//
//   node scripts/record-payout.mjs --list
//   node scripts/record-payout.mjs <taskId> <txHash>
//
// Env: DATA_DIR, CHAIN_RPC_URL or PUBLIC_RPC_URL, CHAIN_ID (4663), USDG_ADDRESS. Prints one JSON line.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { openDb } from "../app/db.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const USDG = env.USDG_ADDRESS || "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const RPC = env.CHAIN_RPC_URL || env.PUBLIC_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const db = openDb(path.join(env.DATA_DIR || path.join(ROOT, "data"), "app.db"));
const out = (o) => { console.log(JSON.stringify(o)); process.exit(o.error ? 1 : 0); };
const now = () => Math.floor(Date.now() / 1000);

const [a1, a2] = process.argv.slice(2);
if (a1 === "--list") {
  const rows = db.prepare("select id, summary, worker, bounty, updated_at from tasks where state = 'checking' order by updated_at").all();
  out({ pending: rows.map((t) => {
    const a = db.prepare("select n, created_at from attempts where task_id = ? and outcome = 'condition-true' order by n desc limit 1").get(t.id);
    return { id: t.id, summary: t.summary, worker: t.worker, bountyUsdg: t.bounty, attempt: a?.n ?? null, wonAt: a?.created_at ?? t.updated_at };
  }) });
}

if (!/^[0-9a-f]{16}$/.test(a1 || "") || !/^0x[0-9a-fA-F]{64}$/.test(a2 || "")) out({ error: "usage: record-payout.mjs --list | <taskId> <txHash>" });
const t = db.prepare("select * from tasks where id = ?").get(a1);
if (!t) out({ error: "task not found" });
if (t.state === "paid") out({ error: `already paid (${t.release_tx})` });
if (t.state !== "checking") out({ error: `task is ${t.state}, not waiting for a payout` });
if (db.prepare("select id from tasks where release_tx = ?").get(a2)) out({ error: "that transaction is already recorded for another task" });

const provider = new ethers.JsonRpcProvider(RPC, Number(env.CHAIN_ID || 4663), { staticNetwork: true });
const r = await provider.getTransactionReceipt(a2).catch((e) => out({ error: "rpc: " + e.message }));
if (!r) out({ error: "transaction not found or not mined yet" });
if (r.status !== 1) out({ error: "that transaction failed on chain" });
const iface = new ethers.Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const want = ethers.parseUnits(t.bounty, 6);
let paid = 0n;
for (const log of r.logs) {
  if (log.address.toLowerCase() !== USDG.toLowerCase()) continue;
  let ev; try { ev = iface.parseLog(log); } catch { continue; }
  if (ev?.name === "Transfer" && ev.args.to.toLowerCase() === t.worker.toLowerCase()) paid += ev.args.value;
}
if (paid === 0n) out({ error: `no USDG transfer to the worker ${t.worker} in that transaction` });
if (paid < want) out({ error: `sent ${ethers.formatUnits(paid, 6)} USDG, the bounty is ${t.bounty}` });

const a = db.prepare("select n from attempts where task_id = ? and outcome = 'condition-true' order by n desc limit 1").get(t.id);
db.prepare("update tasks set state = 'paid', release_tx = ?, updated_at = ? where id = ?").run(a2, now(), t.id);
if (a) db.prepare("update attempts set release_tx = ? where task_id = ? and n = ?").run(a2, t.id, a.n);
db.prepare("insert into events values (?,?,?,?,?)").run(now(), t.id, "paid", null, JSON.stringify({ tx: a2, usdg: ethers.formatUnits(paid, 6), manual: true }));
out({ ok: true, id: t.id, worker: t.worker, usdg: ethers.formatUnits(paid, 6), tx: a2 });
