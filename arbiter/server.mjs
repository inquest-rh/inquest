// Arbiter HTTP service. Only the app talks to it (Bearer ARBITER_TOKEN); /v1/info is public.
//   GET  /v1/info     public keys, signer, mode (local | tdx), escrow
//   POST /v1/judge    { taskId, attempt, termsBox, exploitBox, requesterKey, payee }
//   POST /v1/release  { taskId, attempt, exploit, signature }   resend a payout, safe to repeat
// Env: ARBITER_PORT (3701), ARBITER_HOST (127.0.0.1), ARBITER_TOKEN, ARBITER_DATA, ARBITER_MODE,
//      CHAIN_RPC_URL, CHAIN_ID (4663), ESCROW_ADDRESS, ARBITER_RELAY=1 (send releases itself; needs gas)

import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { loadKeys, createArbiter } from "./arbiter.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;
const PORT = Number(env.ARBITER_PORT || 3701);
const TOKEN = env.ARBITER_TOKEN || "";
if (TOKEN.length < 24) { console.error("ARBITER_TOKEN (24+ characters) is required"); process.exit(1); }

const keys = await loadKeys(env.ARBITER_DATA || path.join(ROOT, "data", "arbiter"));
const provider = env.CHAIN_RPC_URL ? new ethers.JsonRpcProvider(env.CHAIN_RPC_URL, Number(env.CHAIN_ID || 4663), { staticNetwork: true }) : null;
const arb = createArbiter({ keys, mode: env.ARBITER_MODE === "tdx" ? "tdx" : "local", chainId: Number(env.CHAIN_ID || 4663), escrow: env.ESCROW_ADDRESS || null, provider, relay: env.ARBITER_RELAY === "1", log: (m) => console.log(new Date().toISOString(), m) });

const authed = (req) => { const h = String(req.headers.authorization || ""); const a = Buffer.from(h), b = Buffer.from("Bearer " + TOKEN); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((ok, no) => { let s = ""; req.on("data", (d) => { s += d; if (s.length > 4_000_000) { no(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } }); req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch { no(Object.assign(new Error("bad json"), { status: 400 })); } }); });

http.createServer(async (req, res) => {
  try {
    const p = new URL(req.url, "http://x").pathname;
    if (p === "/v1/info" && req.method === "GET") return send(res, 200, arb.info());
    if (!authed(req)) return send(res, 401, { error: "unauthorized" });
    if (p === "/v1/judge" && req.method === "POST") return send(res, 200, await arb.judge(await body(req)));
    if (p === "/v1/release" && req.method === "POST") return send(res, 200, await arb.release(await body(req)));
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, e.status || 500, { error: e.status ? e.message : "arbiter error: " + (e.shortMessage || e.message) });
  }
}).listen(PORT, env.ARBITER_HOST || "127.0.0.1", () => console.log(`arbiter ${arb.info().mode} on :${PORT} signer ${keys.wallet.address}`));
