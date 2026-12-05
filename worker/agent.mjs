// The Hunter as a worker on the task board: asks for open tasks, works the ones it is approved for, and
// submits only an exploit it has already confirmed locally.
//   node worker/agent.mjs        env: APP_URL, WORKER_KEY (private key of the worker wallet; it never needs funds)

import { ethers } from "ethers";
import { fileURLToPath } from "node:url";
import { Client } from "../sdk/client.mjs";
import { hunt } from "./hunter.mjs";

/** One pass: request what is open, then work what is locked to us. Returns what it did. */
export async function workOnce(client, { log = () => {}, maxRequests = 5 } = {}) {
  const did = { requested: [], submitted: [], skipped: [] };
  const me = client.wallet.address.toLowerCase();
  const mineWork = await client.work();
  const asked = new Set(mineWork.map((t) => t.id));
  for (const t of (await client.open()).slice(0, maxRequests)) {
    if (asked.has(t.id) || (t.requester || "").toLowerCase() === me) continue;
    try { await client.request(t.id); did.requested.push(t.id); log(`asked for ${t.id}: ${t.summary}`); } catch (e) { log(`ask ${t.id}: ${e.message}`); }
  }
  for (const t of await client.work()) {
    if (t.state !== "working") continue;
    // approved (one hunter, or one of many) and with attempts left
    const v = await client.task(t.id);
    if (v.role !== "worker") continue;
    if (v.you ? v.you.attemptsLeft <= 0 : t.attemptsUsed >= t.maxAttempts) continue;
    const terms = await client.terms(t.id);
    const r = await hunt(terms, { log });
    if (!r.found) { did.skipped.push({ id: t.id, reason: r.reason }); log(`${t.id}: nothing found (${r.reason}); no attempt used`); continue; }
    const s = await client.submit(t.id, r.exploit);
    did.submitted.push({ id: t.id, outcome: s.outcome, tx: s.payout?.tx || null });
    log(`${t.id}: submitted, ${s.outcome}${s.payout?.tx ? ", paid " + s.payout.tx : ""}`);
  }
  return did;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.env.APP_URL || "http://127.0.0.1:3700";
  if (!process.env.WORKER_KEY) { console.error("WORKER_KEY is required"); process.exit(1); }
  const client = await Client.connect({ base, wallet: new ethers.Wallet(process.env.WORKER_KEY) });
  const log = (m) => console.log(new Date().toISOString(), m);
  log(`hunter working as ${client.wallet.address} on ${base}`);
  for (;;) {
    try { await workOnce(client, { log }); } catch (e) { log("pass failed: " + e.message); if (e.status === 401) await client.signIn().catch(() => {}); }
    await new Promise((r) => setTimeout(r, Number(process.env.POLL_MS || 60_000)));
  }
}
