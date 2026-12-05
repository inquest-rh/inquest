// Scan API: send one contract, get the Hunter's checked exploit back. Paid per call with x402 in USDG.
// Unlike sealed tasks, the source arrives readable: it is kept in memory for the scan only, never stored or logged.
//   GET  /v1                   name, price, limits
//   GET  /.well-known/x402     the paid endpoint and what it accepts
//   POST /v1/scan              { source, condition?, scenarioEth? }  → 402 offer, or the result once paid
// Env: SCAN_PORT (3702), SCAN_HOST, CHAIN_RPC_URL, CHAIN_ID, USDG_ADDRESS, SCAN_PAY_TO, SCAN_PRICE (100000 = 0.10 USDG),
//      SCAN_RELAYER_KEY (pays gas to settle), USDG_EIP712_NAME / USDG_EIP712_VERSION (else read from the token), SCAN_ORIGIN

import http from "node:http";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { prepare } from "./prepare.mjs";
import { createX402 } from "./x402.mjs";
import { hunt } from "../worker/hunter.mjs";
import { describeCondition } from "../core/terms.mjs";

export function createScan({ provider, relayer, usdg, payTo, price = 100_000n, chainId = 4663, origin = "http://127.0.0.1:3702", name, version, maxWaiting = 5, budgetMs = 90_000 }) {
  const pay = createX402({ provider, relayer, asset: usdg, payTo, price, chainId, name, version, resource: origin + "/v1/scan" });
  let running = 0, waiting = 0;
  let chainQ = Promise.resolve();
  const stats = { scans: 0, found: 0, since: new Date().toISOString() };
  const LIMITS = { sourceCharacters: 100_000, timeBudgetSeconds: budgetMs / 1000, concurrent: 1, waiting: maxWaiting };

  const send = (res, code, obj, headers = {}) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*", "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE", ...headers }); res.end(JSON.stringify(obj)); };
  const readBody = (req) => new Promise((ok, no) => { let s = ""; req.on("data", (d) => { s += d; if (s.length > 200_000) { no(Object.assign(new Error("body too large"), { status: 413 })); req.destroy(); } }); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(Object.assign(new Error("bad json"), { status: 400 })); } }); });

  async function scan(src, conditions, scenarioEth) {
    const t0 = Date.now();
    const checked = [];
    let tried = 0;
    for (const condition of conditions) {
      if (Date.now() - t0 > budgetMs) break;
      checked.push(condition);
      const r = await hunt({ v: 1, source: src, condition, scenarioEth: String(scenarioEth), compiler: "0.8.24" });
      tried += r.tried || 0;
      if (r.found) return { found: true, condition, conditionsChecked: checked, exploitSource: r.exploit, calls: r.calls, target: r.target, tried, durationMs: Date.now() - t0 };
    }
    return { found: false, conditionsChecked: checked, tried, durationMs: Date.now() - t0, reason: "no candidate made any checked condition true" };
  }

  async function handle(req, res) {
    const p = new URL(req.url, origin).pathname;
    try {
      if (req.method === "OPTIONS") return send(res, 204, {}, { "access-control-allow-headers": "content-type, payment-signature, x-payment", "access-control-allow-methods": "GET, POST" });
      if (p === "/v1" && req.method === "GET") return send(res, 200, { name: "Hunter scan API", version: "0.1.0", endpoint: origin + "/v1/scan", price: { amount: String(price), asset: usdg, symbol: "USDG", decimals: 6, network: `eip155:${chainId}` }, payment: "x402 exact (EIP-3009 transferWithAuthorization), settled by this server; charged per scan, found or not", limits: LIMITS, privacy: "The source is used in memory for the scan only and never stored or logged. Scans do not run in an enclave.", stats, relayer: relayer ? relayer.address : null });
      // payments need somewhere to land and a relayer to settle them; until both are set, say so plainly
      const ready = !!(payTo && relayer);
      if (p === "/.well-known/x402" && req.method === "GET" && !ready) return send(res, 503, { error: "scan payments are not open yet" });
      if (p === "/.well-known/x402" && req.method === "GET") return send(res, 200, { x402Version: 2, resources: [{ resource: origin + "/v1/scan", method: "POST", accepts: [await pay.requirements()] }] });
      if (p !== "/v1/scan" || req.method !== "POST") return send(res, 404, { error: "not found" });

      const b = await readBody(req);
      const source = b.source ?? b.code ?? b.contract ?? b.solidity;
      if (typeof source !== "string" || source.trim().length < 20) return send(res, 400, { error: "send the Solidity code as source" });
      if (source.length > LIMITS.sourceCharacters) return send(res, 400, { error: `source over ${LIMITS.sourceCharacters} characters` });
      const eth = b.scenarioEth == null ? "10" : String(b.scenarioEth);
      if (!(Number(eth) >= 0 && Number(eth) <= 1000)) return send(res, 400, { error: "scenarioEth must be 0 to 1000" });
      // everything that can be refused is refused before any payment is asked for
      const prep = prepare(source, { condition: b.condition || null, scenarioEth: eth });
      if (prep.error) return send(res, 400, { error: prep.error, errors: prep.errors?.slice(0, 3) });
      if (!ready) return send(res, 503, { error: "scan payments are not open yet" });
      if (running + waiting > maxWaiting) return send(res, 503, { error: "queue full, try again in a minute" });

      const v = await pay.verify(Object.fromEntries(Object.entries(req.headers).map(([k, x]) => [k.toLowerCase(), x])));
      if (!v.ok) { const o = await pay.offer(v.reason); return send(res, o.status, o.body, o.headers); }
      let settled;
      try { settled = await (chainQ = chainQ.catch(() => {}).then(() => pay.settle(v))); }
      catch (e) { const o = await pay.offer("settlement failed: " + (e.shortMessage || e.message)); return send(res, o.status, o.body, o.headers); }

      waiting++;
      while (running >= 1) await new Promise((r) => setTimeout(r, 200));
      waiting--; running++;
      let r;
      try { r = await scan(prep.source, prep.conditions, eth); } finally { running--; }
      stats.scans++; if (r.found) stats.found++;
      const summary = r.found
        ? `Exploitable. The Hunter wrote an exploit and ran it twice on fresh chains, and both times ${describeCondition(r.condition)}. It calls ${r.calls.join(", ")}.`
        : `Nothing found for the ${r.conditionsChecked.length} condition${r.conditionsChecked.length === 1 ? "" : "s"} checked, after ${r.tried} candidates. This is not a statement that the contract is safe.`;
      return send(res, 200, { ...r, summary, notes: prep.notes, functionsSeen: prep.functions, scenarioEth: eth, payment: settled }, { "PAYMENT-RESPONSE": pay.encode(settled) });
    } catch (e) {
      if (!e.status) console.error("scan error", e.message); // never the source
      send(res, e.status || 500, { error: e.status ? e.message : "scan error" });
    }
  }
  return { handle, stats };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const chainId = Number(env.CHAIN_ID || 4663);
  const provider = new ethers.JsonRpcProvider(env.CHAIN_RPC_URL, chainId, { staticNetwork: true });
  const relayer = env.SCAN_RELAYER_KEY ? new ethers.Wallet(env.SCAN_RELAYER_KEY, provider) : null;
  if (env.SCAN_PAY_TO && !ethers.isAddress(env.SCAN_PAY_TO)) { console.error("SCAN_PAY_TO is not an address"); process.exit(1); }
  const port = Number(env.SCAN_PORT || 3702);
  const s = createScan({ provider, relayer, usdg: env.USDG_ADDRESS || "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", payTo: env.SCAN_PAY_TO ? ethers.getAddress(env.SCAN_PAY_TO) : null, price: BigInt(env.SCAN_PRICE || 100_000), chainId, origin: env.SCAN_ORIGIN || `http://127.0.0.1:${port}`, name: env.USDG_EIP712_NAME, version: env.USDG_EIP712_VERSION });
  http.createServer(s.handle).listen(port, env.SCAN_HOST || "127.0.0.1", () => console.log(`scan API on :${port}, relayer ${relayer ? relayer.address : "none"}, pay to ${env.SCAN_PAY_TO || "not set"}`));
}
