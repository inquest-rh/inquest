// App server: public task board, wallet sign-in, the task lifecycle, and stats.
// It stores ciphertext boxes and public fields only. Sealing happens in browsers and agents; checking happens in
// the arbiter; money moves only in the escrow contract, by wallets and by the arbiter's signed verdict.
//
// Lifecycle: open → requested → approved → working → (checking) → paid
//                                   ↘ cancelled          ↘ exhausted / refunded
//
// Payout modes. With ESCROW_ADDRESS set, the requester locks the bounty on chain and a true verdict releases it.
// Without it the payout is manual: an approved task starts at once, a true verdict waits as "checking" until the
// owner pays the worker in USDG and records that transfer (scripts/record-payout.mjs checks it on chain first);
// a deadline with no true verdict ends the task as "exhausted".
// Manual tasks take many hunters: each approved request gets its own sealed terms and its own attempts
// (max_attempts per hunter), and the first true verdict wins the task and closes it for everyone else.
//
// Env: APP_PORT (3700), APP_HOST (127.0.0.1), APP_ORIGIN, BRAND, DATA_DIR, ARBITER_URL, ARBITER_TOKEN,
//      CHAIN_RPC_URL, CHAIN_ID (4663), ESCROW_ADDRESS, USDG_ADDRESS, MAX_BOUNTY_USDG (1000),
//      PUBLIC_RPC_URL (handed to browser wallets), EXPLORER_URL (tx links, optional)

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { openDb } from "./app/db.mjs";
import { verifySiwe } from "./app/siwe.mjs";
import { createChain } from "./app/chain.mjs";
import { isBox } from "./core/sealing.mjs";
import { LIMITS } from "./core/terms.mjs";
import { dealId } from "./core/verdict.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

export function createApp(o = {}) {
  const cfg = {
    brand: o.brand ?? env.BRAND ?? "Inquest",
    origin: o.origin ?? env.APP_ORIGIN ?? `http://localhost:${env.APP_PORT || 3700}`,
    dataDir: o.dataDir ?? env.DATA_DIR ?? path.join(ROOT, "data"),
    arbiterUrl: o.arbiterUrl ?? env.ARBITER_URL ?? "http://127.0.0.1:3701",
    arbiterToken: o.arbiterToken ?? env.ARBITER_TOKEN ?? "",
    chainId: Number(o.chainId ?? env.CHAIN_ID ?? 4663),
    rpcUrl: o.rpcUrl ?? env.CHAIN_RPC_URL ?? "",
    escrow: o.escrow ?? env.ESCROW_ADDRESS ?? "",
    usdg: o.usdg ?? env.USDG_ADDRESS ?? "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
    maxBounty: Number(o.maxBounty ?? env.MAX_BOUNTY_USDG ?? 1000),
    publicRpc: o.publicRpc ?? env.PUBLIC_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com",
    explorer: o.explorer ?? env.EXPLORER_URL ?? "",
    manual: !(o.escrow ?? env.ESCROW_ADDRESS),
    limits: { openTasks: 5, postsPerDay: 10, activeRequests: 10 },
    // starter tasks and our own test wallets are left out of /api/stats
    internal: new Set((o.internalWallets ?? (env.INTERNAL_WALLETS || "").split(",")).filter(Boolean).map((a) => a.toLowerCase()))
  };
  const domain = new URL(cfg.origin).host;
  const STATEMENT = `Sign in to ${cfg.brand}. This does not send a transaction or cost anything.`;
  const db = openDb(path.join(cfg.dataDir, "app.db"));
  const chain = createChain({ rpcUrl: cfg.rpcUrl, chainId: cfg.chainId, escrow: cfg.escrow, usdg: cfg.usdg });
  const now = () => Math.floor(Date.now() / 1000);
  const q = (sql) => db.prepare(sql);
  const fail = (status, msg) => Object.assign(new Error(msg), { status });
  const event = (taskId, kind, actor, detail) => q("insert into events values (?,?,?,?,?)").run(now(), taskId, kind, actor || null, detail ? JSON.stringify(detail) : null);

  // ---------- arbiter ----------
  let arbInfo = { at: 0, v: null };
  async function arbiter() {
    if (arbInfo.v && Date.now() - arbInfo.at < 60_000) return arbInfo.v;
    const r = await fetch(cfg.arbiterUrl + "/v1/info", { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw fail(503, "the arbiter cannot be reached");
    arbInfo = { at: Date.now(), v: await r.json() };
    return arbInfo.v;
  }
  async function arbiterPost(p, body) {
    let r;
    try { r = await fetch(cfg.arbiterUrl + p, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + cfg.arbiterToken }, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) }); }
    catch { throw fail(503, "the arbiter cannot be reached"); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(r.status === 409 ? 409 : 503, j.error || "arbiter error");
    return j;
  }

  // ---------- sessions ----------
  const cookie = (req, name) => { const m = new RegExp("(?:^|; )" + name + "=([^;]+)").exec(req.headers.cookie || ""); return m ? m[1] : null; };
  function who(req) {
    const sid = cookie(req, "sid");
    if (!sid) return null;
    const s = q("select address, exp from sessions where sid = ?").get(sid);
    return s && s.exp > now() ? s.address : null;
  }
  const must = (req) => { const a = who(req); if (!a) throw fail(401, "sign in first"); return a; };
  const secure = cfg.origin.startsWith("https://") ? "; Secure" : "";

  // ---------- views ----------
  const FINAL = ["paid", "refunded", "cancelled"];
  const pub = (t) => ({
    id: t.id, state: t.state, requester: t.requester, bountyUsdg: t.bounty, maxAttempts: t.max_attempts, attemptsUsed: t.attempts_used,
    deadlineHours: t.deadline_hours, summary: t.summary, commitment: t.commitment, chainId: cfg.chainId,
    dealId: t.deal_id, escrow: t.deal_id ? cfg.escrow : null, expiresAt: t.expiry, worker: t.worker, lockTx: t.lock_tx, releaseTx: t.release_tx, refundTx: t.refund_tx,
    payout: cfg.manual ? "manual" : "escrow", createdAt: t.created_at, updatedAt: t.updated_at
  });
  // What a stranger sees: no wallet and no transaction that leads to one. Only the requester and the worker get them.
  const anon = (t, me) => {
    const p = pub(t);
    if (me && (same(me, t.requester) || same(me, t.worker))) return p;
    return { ...p, requester: "", worker: t.worker ? "" : null, dealId: null, escrow: null, lockTx: null, releaseTx: null, refundTx: null };
  };
  const task = (id) => { const t = q("select * from tasks where id = ?").get(String(id)); if (!t) throw fail(404, "task not found"); return t; };
  const setState = (id, state, extra = {}) => {
    const cols = Object.keys(extra);
    q(`update tasks set state = ?, updated_at = ?${cols.map((c) => `, ${c} = ?`).join("")} where id = ?`).run(state, now(), ...cols.map((c) => extra[c]), id);
  };
  const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

  // manual mode: a started task whose deadline passed with no true verdict ends as exhausted
  let swept = 0;
  function sweep() {
    if (!cfg.manual || Date.now() - swept < 30_000) return;
    swept = Date.now();
    for (const t of q("select id from tasks where state = 'working' and expiry is not null and expiry < ?").all(now())) { setState(t.id, "exhausted"); event(t.id, "deadline", null); }
  }

  // ---------- handlers ----------
  const routes = [];
  const on = (method, pattern, fn) => routes.push({ method, re: new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), fn });

  on("GET", "/api/config", async () => ({ brand: cfg.brand, payout: cfg.manual ? "manual" : "escrow", chainId: cfg.chainId, escrow: cfg.escrow || null, usdg: cfg.usdg, maxBountyUsdg: cfg.maxBounty, feeBps: chain ? await chain.fee().catch(() => null) : null, limits: LIMITS, chain: chain ? "on" : "off", publicRpcUrl: cfg.publicRpc || null, explorerUrl: cfg.explorer || null }));
  on("GET", "/api/arbiter", async () => arbiter());

  on("GET", "/api/auth/nonce", async (req, res) => {
    const nonce = crypto.randomBytes(12).toString("hex");
    q("delete from nonces where exp < ?").run(now());
    q("insert into nonces values (?, ?)").run(nonce, now() + 600);
    return { nonce, domain, uri: cfg.origin, chainId: cfg.chainId, statement: STATEMENT };
  });
  on("POST", "/api/auth/verify", async (req, res, b) => {
    const m = /\nNonce: ([0-9a-f]{24})\n/.exec(String(b.message || ""));
    const n = m && q("select nonce from nonces where nonce = ? and exp > ?").get(m[1], now());
    let address;
    try { address = verifySiwe({ message: b.message, signature: b.signature, domain, chainId: cfg.chainId, nonce: n ? n.nonce : null, statement: STATEMENT }); }
    catch (e) { throw fail(401, e.message); }
    q("delete from nonces where nonce = ?").run(n.nonce); // works once
    const sid = crypto.randomBytes(24).toString("base64url");
    q("insert into sessions values (?, ?, ?)").run(sid, address, now() + 7 * 86400);
    res.setHeader("set-cookie", `sid=${sid}; Path=/; Max-Age=${7 * 86400}; HttpOnly; SameSite=Lax${secure}`);
    return { address };
  });
  on("GET", "/api/auth/session", async (req) => ({ address: who(req) }));
  on("POST", "/api/auth/logout", async (req, res) => { const sid = cookie(req, "sid"); if (sid) q("delete from sessions where sid = ?").run(sid); res.setHeader("set-cookie", "sid=; Path=/; Max-Age=0"); return { ok: true }; });

  on("GET", "/api/tasks", async (req, res, b, url) => {
    const view = url.searchParams.get("view") || "open";
    if (view === "open") { const me = who(req); return { tasks: q(`select * from tasks where state in ('open','requested'${cfg.manual ? ",'working'" : ""}) order by created_at desc limit 200`).all().map((t) => anon(t, me)) }; }
    const me = must(req);
    if (view === "mine") return { tasks: q("select * from tasks where requester = ? order by created_at desc limit 200").all(me).map(pub) };
    if (view === "work") return { tasks: q("select t.* from tasks t left join requests r on r.task_id = t.id and r.worker = ? where t.worker = ? or r.worker = ? group by t.id order by t.updated_at desc limit 200").all(me, me, me).map((t) => anon(t, me)) };
    throw fail(400, "view must be open, mine or work");
  });

  on("POST", "/api/tasks", async (req, res, b) => {
    const me = must(req);
    if (!/^[0-9a-f]{16}$/.test(b.id || "")) throw fail(400, "id must be 16 hex characters");
    if (!/^0x[0-9a-f]{64}$/.test(b.commitment || "")) throw fail(400, "commitment must be 32 bytes of hex");
    const bounty = Number(b.bountyUsdg);
    if (!(bounty >= 0.01 && bounty <= cfg.maxBounty) || !/^\d+(\.\d{1,6})?$/.test(String(b.bountyUsdg))) throw fail(400, `bounty must be 0.01 to ${cfg.maxBounty} USDG`);
    const att = Number(b.maxAttempts), hours = Number(b.deadlineHours);
    if (!(Number.isInteger(att) && att >= 1 && att <= LIMITS.maxAttempts)) throw fail(400, `attempts must be 1 to ${LIMITS.maxAttempts}`);
    if (!(Number.isInteger(hours) && hours >= LIMITS.minHours && hours <= LIMITS.maxHours)) throw fail(400, `deadline must be ${LIMITS.minHours} to ${LIMITS.maxHours} hours`);
    const summary = String(b.summary || "").replace(/\s+/g, " ").trim();
    if (summary.length < LIMITS.summaryMin || summary.length > LIMITS.summaryMax) throw fail(400, `summary must be ${LIMITS.summaryMin} to ${LIMITS.summaryMax} characters`);
    if (!/^[0-9a-f]{64}$/.test(b.requesterKey || "")) throw fail(400, "requesterKey must be an X25519 public key");
    const arb = await arbiter();
    if (!isBox(b.terms?.arbiter) || b.terms.arbiter.to !== arb.sealingPublicKey) throw fail(400, "terms.arbiter must be a box sealed to the arbiter's current key");
    if (!isBox(b.terms?.requester) || b.terms.requester.to !== b.requesterKey) throw fail(400, "terms.requester must be a box sealed to your own key");
    if (q("select id from tasks where id = ?").get(b.id)) throw fail(409, "id already used");
    const open = q(`select count(*) n from tasks where requester = ? and state not in ('paid','refunded','cancelled','exhausted')`).get(me).n;
    if (open >= cfg.limits.openTasks) throw fail(429, `at most ${cfg.limits.openTasks} unfinished tasks per wallet`);
    if (q("select count(*) n from tasks where requester = ? and created_at > ?").get(me, now() - 86400).n >= cfg.limits.postsPerDay) throw fail(429, "daily posting limit reached");
    const t = now();
    q(`insert into tasks (id,state,requester,bounty,max_attempts,deadline_hours,summary,commitment,requester_key,box_arbiter,box_requester,created_at,updated_at)
       values (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.id, "open", me, String(b.bountyUsdg), att, hours, summary, b.commitment, b.requesterKey, JSON.stringify(b.terms.arbiter), JSON.stringify(b.terms.requester), t, t);
    event(b.id, "posted", me, { bounty: b.bountyUsdg });
    return { task: pub(task(b.id)) };
  });

  on("GET", "/api/tasks/:id", async (req, res, b, url, prm) => {
    const t = task(prm.id);
    const me = who(req);
    const mine = me && !same(me, t.requester) ? q("select * from requests where task_id = ? and worker = ?").get(t.id, me) : null;
    const role = same(me, t.requester) ? "requester"
      : cfg.manual ? (mine?.approved_at && mine.box_worker ? "worker" : "viewer")
      : same(me, t.worker) && t.box_worker ? "worker" : "viewer";
    const attempts = q("select n, worker, outcome, verdict, box_details, release_tx, created_at from attempts where task_id = ? order by n").all(t.id).map((a) => {
      const v = a.verdict ? JSON.parse(a.verdict) : null;
      const seen = role === "requester" || same(me, a.worker);
      return { n: a.n, worker: seen ? a.worker : "", outcome: a.outcome, releaseTx: seen ? a.release_tx : null, createdAt: a.created_at, verdict: v && { outcome: v.outcomeName, signature: v.signature, exploit: v.exploit, terms: v.terms }, details: role === "requester" && a.box_details ? JSON.parse(a.box_details) : undefined };
    });
    const boxes = role === "requester" ? { terms: JSON.parse(t.box_requester) } : role === "worker" ? { terms: JSON.parse(cfg.manual ? mine.box_worker : t.box_worker) } : {};
    const used = (w) => q("select count(*) n from attempts where task_id = ? and worker = ?").get(t.id, w).n;
    const out = { task: { ...anon(t, me), hunters: q("select count(*) n from requests where task_id = ? and approved_at is not null").get(t.id).n }, role, boxes, attempts };
    if (mine) out.you = { asked: true, approved: !!mine.approved_at, attemptsUsed: used(me), attemptsLeft: Math.max(0, t.max_attempts - used(me)) };
    if (role === "requester") out.requests = q("select worker, worker_key workerKey, created_at createdAt, approved_at approvedAt from requests where task_id = ? order by created_at").all(t.id).map((r) => ({ ...r, approved: !!r.approvedAt, attemptsUsed: used(r.worker) }));
    return out;
  });

  on("POST", "/api/tasks/:id/request", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (!["open", "requested", ...(cfg.manual ? ["working"] : [])].includes(t.state)) throw fail(409, "this task is not taking requests");
    if (same(me, t.requester)) throw fail(403, "you cannot work on your own task");
    if (!/^[0-9a-f]{64}$/.test(b.workerKey || "")) throw fail(400, "workerKey must be an X25519 public key");
    const active = q("select count(*) n from requests r join tasks t on t.id = r.task_id where r.worker = ? and r.approved_at is null and t.state in ('open','requested','approved','working')").get(me).n;
    if (active >= cfg.limits.activeRequests) throw fail(429, `at most ${cfg.limits.activeRequests} pending requests per wallet`);
    // once approved, the terms are sealed to that key: it stays
    q("insert into requests (task_id, worker, worker_key, created_at) values (?,?,?,?) on conflict(task_id, worker) do update set worker_key = excluded.worker_key where approved_at is null").run(t.id, me, b.workerKey, now());
    if (t.state === "open") setState(t.id, "requested");
    event(t.id, "requested", me);
    return { task: pub(task(t.id)) };
  });

  // The requester picks a worker and hands over the terms re-sealed to that worker's key.
  on("POST", "/api/tasks/:id/approve", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (!same(me, t.requester)) throw fail(403, "not your task");
    if (cfg.manual) {
      if (!["requested", "working"].includes(t.state)) throw fail(409, t.state === "open" ? "approve a worker after one has asked" : `the task is ${t.state}`);
      const r = q("select * from requests where task_id = ? and worker = ?").get(t.id, ethers.isAddress(b.worker) ? ethers.getAddress(b.worker) : "");
      if (!r) throw fail(400, "that wallet has not asked for this task");
      if (r.approved_at) throw fail(409, "that worker is already approved");
      if (!isBox(b.termsForWorker) || b.termsForWorker.to !== r.worker_key) throw fail(400, "termsForWorker must be sealed to that worker's key");
      q("update requests set box_worker = ?, approved_at = ? where task_id = ? and worker = ?").run(JSON.stringify(b.termsForWorker), now(), t.id, r.worker);
      // the first approval starts the clock; later hunters join the same deadline
      if (t.state === "requested") setState(t.id, "working", { deal_id: dealId(t.id), expiry: now() + t.deadline_hours * 3600 });
      event(t.id, "approved", me, { worker: r.worker });
      return { task: pub(task(t.id)), lock: null };
    }
    if (!["requested", "approved"].includes(t.state)) throw fail(409, "approve a worker after one has asked");
    const r = q("select * from requests where task_id = ? and worker = ?").get(t.id, ethers.isAddress(b.worker) ? ethers.getAddress(b.worker) : "");
    if (!r) throw fail(400, "that wallet has not asked for this task");
    if (!isBox(b.termsForWorker) || b.termsForWorker.to !== r.worker_key) throw fail(400, "termsForWorker must be sealed to that worker's key");
    setState(t.id, "approved", { worker: r.worker, worker_key: r.worker_key, box_worker: JSON.stringify(b.termsForWorker), deal_id: dealId(t.id) });
    event(t.id, "approved", me, { worker: r.worker });
    return { task: pub(task(t.id)), lock: await lockPlan(task(t.id)) };
  });

  async function lockPlan(t) {
    if (!chain) return null;
    const amount = ethers.parseUnits(t.bounty, 6);
    const feeUnits = (amount * BigInt(await chain.fee())) / 10_000n;
    const expiry = (await chain.now()) + t.deadline_hours * 3600;
    return { escrow: cfg.escrow, usdg: cfg.usdg, dealId: dealId(t.id), payee: t.worker, amount: amount.toString(), fee: feeUnits.toString(), expiry, terms: t.commitment,
      txs: chain.lockTxs({ taskId: t.id, payee: t.worker, amount, fee: feeUnits, expiry, terms: t.commitment }) };
  }
  on("GET", "/api/tasks/:id/lock", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (!same(me, t.requester) || t.state !== "approved") throw fail(409, "nothing to lock");
    return { lock: await lockPlan(t) };
  });

  // The requester's wallet sent the lock; the app reads it back from the chain before the work starts.
  // Checks a Locked event against the task and moves it to working. Used by the wallet's report and by the chain scan.
  async function confirmLock(t, txHash, by) {
    const r = await chain.eventIn(txHash, "Locked", t.id);
    if (r.pending) throw fail(409, "the transaction is not mined yet; try again in a few seconds");
    if (r.failed || r.missing) throw fail(422, "that transaction did not lock this task");
    const e = r.ev;
    const problems = [];
    if (!same(e.payer, t.requester)) problems.push("payer is not the requester");
    if (!same(e.payee, t.worker)) problems.push("payee is not the approved worker");
    if (e.amount !== ethers.parseUnits(t.bounty, 6)) problems.push("amount differs from the bounty");
    if (e.terms.toLowerCase() !== t.commitment.toLowerCase()) problems.push("terms hash differs from the task's commitment");
    const block = await chain.provider.getBlock(r.block);
    const want = Number(block.timestamp) + t.deadline_hours * 3600;
    if (Math.abs(Number(e.expiry) - want) > 2 * 3600) problems.push("expiry does not match the deadline");
    if (problems.length) throw fail(422, problems.join("; "));
    setState(t.id, "working", { lock_tx: txHash, expiry: Number(e.expiry) });
    event(t.id, "locked", by, { tx: txHash });
  }

  on("POST", "/api/tasks/:id/lock/confirm", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (!same(me, t.requester)) throw fail(403, "not your task");
    if (t.state !== "approved") throw fail(409, "this task is not waiting for a lock");
    if (!chain) throw fail(503, "chain reads are off on this server");
    // no hash: look the lock up on chain (the wallet sent it but the page never heard back)
    const hash = b.txHash || await chain.findLock(t.id);
    if (!/^0x[0-9a-f]{64}$/i.test(hash || "")) throw fail(404, "no lock for this task found on chain yet");
    await confirmLock(t, hash, me);
    return { task: pub(task(t.id)) };
  });

  // Tasks whose lock is on chain but was never reported: pick them up from the chain.
  async function syncLocks(log = () => {}) {
    if (!chain) return;
    for (const t of q("select * from tasks where state = 'approved' and deal_id is not null").all()) {
      try {
        if ((await chain.deal(t.id)).state !== "locked") continue;
        const hash = await chain.findLock(t.id);
        if (hash) { await confirmLock(t, hash, "chain"); log(`lock picked up from chain for ${t.id}`); }
      } catch (e) { log(`lock sync ${t.id}: ${e.message}`); }
    }
  }

  on("POST", "/api/tasks/:id/cancel", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (!same(me, t.requester)) throw fail(403, "not your task");
    if (!["open", "requested", "approved"].includes(t.state)) throw fail(409, "a locked task cannot be cancelled; it can be refunded after its deadline");
    setState(t.id, "cancelled"); event(t.id, "cancelled", me);
    return { task: pub(task(t.id)) };
  });

  // The worker submits an exploit sealed to the arbiter. The answer holds the signed verdict.
  on("POST", "/api/tasks/:id/submit", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (cfg.manual) return submitManual(me, t, b);
    if (!same(me, t.worker)) throw fail(403, "only the approved worker can submit");
    if (t.state !== "working") throw fail(409, `the task is ${t.state}`);
    if (t.expiry && t.expiry < now()) throw fail(409, "the deadline has passed");
    if (t.attempts_used >= t.max_attempts) throw fail(409, "no attempts left");
    const arb = await arbiter();
    if (!isBox(b.exploitBox) || b.exploitBox.to !== arb.sealingPublicKey) throw fail(400, "exploitBox must be sealed to the arbiter's current key");
    const n = t.attempts_used + 1;
    const r = await arbiterPost("/v1/judge", { taskId: t.id, attempt: n, termsBox: JSON.parse(t.box_arbiter), exploitBox: b.exploitBox, requesterKey: t.requester_key, payee: t.worker });
    const outcome = r.verdict.outcomeName;
    q("insert into attempts (task_id,n,worker,box_exploit,outcome,verdict,box_details,release_tx,created_at) values (?,?,?,?,?,?,?,?,?)")
      .run(t.id, n, me, JSON.stringify(b.exploitBox), outcome, JSON.stringify(r.verdict), r.detailsBox ? JSON.stringify(r.detailsBox) : null, r.payout?.tx || null, now());
    q("update tasks set attempts_used = ?, updated_at = ? where id = ?").run(n, now(), t.id);
    if (outcome === "condition-true") setState(t.id, r.payout?.tx ? "paid" : "checking", r.payout?.tx ? { release_tx: r.payout.tx } : {});
    else if (n >= t.max_attempts) setState(t.id, "exhausted");
    event(t.id, "attempt", me, { n, outcome, tx: r.payout?.tx || null });
    return { attempt: n, outcome, verdict: { outcome, signature: r.verdict.signature, exploit: r.verdict.exploit }, payout: r.payout, task: pub(task(t.id)) };
  });

  // Many hunters, first true verdict wins. The attempt number is reserved before the arbiter runs, so two hunters
  // submitting at once cannot seal to the same number; the loser of that race is told to seal again.
  async function submitManual(me, t, b) {
    const r = q("select * from requests where task_id = ? and worker = ?").get(t.id, me);
    if (!r?.approved_at) throw fail(403, "only an approved worker can submit");
    if (t.state !== "working") throw fail(409, t.state === "checking" || t.state === "paid" ? "another hunter broke it first" : `the task is ${t.state}`);
    if (t.expiry && t.expiry < now()) throw fail(409, "the deadline has passed");
    if (q("select count(*) n from attempts where task_id = ? and worker = ?").get(t.id, me).n >= t.max_attempts) throw fail(409, "no attempts left");
    const arb = await arbiter();
    if (!isBox(b.exploitBox) || b.exploitBox.to !== arb.sealingPublicKey) throw fail(400, "exploitBox must be sealed to the arbiter's current key");
    const n = t.attempts_used + 1;
    if (b.attempt != null && b.attempt !== n) throw fail(409, "attempt number moved: another hunter submitted just now; seal it again");
    if (q("update tasks set attempts_used = ?, updated_at = ? where id = ? and attempts_used = ? and state = 'working'").run(n, now(), t.id, n - 1).changes !== 1) throw fail(409, "attempt number moved: another hunter submitted just now; seal it again");
    let v;
    try { v = await arbiterPost("/v1/judge", { taskId: t.id, attempt: n, termsBox: JSON.parse(t.box_arbiter), exploitBox: b.exploitBox, requesterKey: t.requester_key, payee: me }); }
    catch (e) { q("update tasks set attempts_used = ? where id = ? and attempts_used = ?").run(n - 1, t.id, n); throw e; }
    const outcome = v.verdict.outcomeName;
    q("insert into attempts (task_id,n,worker,box_exploit,outcome,verdict,box_details,release_tx,created_at) values (?,?,?,?,?,?,?,?,?)")
      .run(t.id, n, me, JSON.stringify(b.exploitBox), outcome, JSON.stringify(v.verdict), v.detailsBox ? JSON.stringify(v.detailsBox) : null, null, now());
    let won = false;
    if (outcome === "condition-true") won = q("update tasks set state = 'checking', worker = ?, worker_key = ?, updated_at = ? where id = ? and state = 'working'").run(me, r.worker_key, now(), t.id).changes === 1;
    event(t.id, "attempt", me, { n, outcome, won });
    return { attempt: n, outcome, won, late: outcome === "condition-true" && !won, verdict: { outcome, signature: v.verdict.signature, exploit: v.verdict.exploit }, payout: null, task: pub(task(t.id)) };
  }

  // Finish a true verdict's payout: ask the arbiter to (re)send it, or read a release someone else sent.
  // The signed release as a plain transaction, so any wallet can send it (the escrow pays only the payee it locked).
  on("GET", "/api/tasks/:id/release", async (req, res, b, url, prm) => {
    must(req); const t = task(prm.id);
    if (!chain || t.state !== "checking") throw fail(409, "nothing to release");
    const a = q("select * from attempts where task_id = ? and outcome = 'condition-true' order by n desc limit 1").get(t.id);
    const v = JSON.parse(a.verdict);
    return { tx: chain.releaseTx(t.id, a.n, v.exploit, v.signature) };
  });

  on("POST", "/api/tasks/:id/settle", async (req, res, b, url, prm) => {
    must(req); const t = task(prm.id);
    if (t.state === "paid") return { task: pub(t) };
    if (t.state !== "checking") throw fail(409, "nothing to settle");
    if (cfg.manual) throw fail(409, "this bounty is paid in USDG to the worker's wallet; the transfer shows on this task once it is recorded");
    const a = q("select * from attempts where task_id = ? and outcome = 'condition-true' order by n desc limit 1").get(t.id);
    const v = JSON.parse(a.verdict);
    if (chain && b.txHash) {
      const r = await chain.eventIn(b.txHash, "Released", t.id);
      if (r.ev) { setState(t.id, "paid", { release_tx: b.txHash }); return { task: pub(task(t.id)) }; }
    }
    const p = await arbiterPost("/v1/release", { taskId: t.id, attempt: a.n, exploit: v.exploit, signature: v.signature });
    if (p.tx) { q("update attempts set release_tx = ? where task_id = ? and n = ?").run(p.tx, t.id, a.n); setState(t.id, "paid", { release_tx: p.tx }); }
    return { task: pub(task(t.id)), payout: p, releaseTx: chain ? chain.releaseTx(t.id, a.n, v.exploit, v.signature) : null };
  });

  // Refund after the deadline + grace: the wallet sends it; the app records it once it is on chain.
  on("POST", "/api/tasks/:id/refund", async (req, res, b, url, prm) => {
    const me = must(req); const t = task(prm.id);
    if (!same(me, t.requester)) throw fail(403, "not your task");
    if (!["working", "exhausted", "checking"].includes(t.state)) throw fail(409, "nothing to refund");
    if (cfg.manual) throw fail(409, "nothing was locked for this task, so there is nothing to refund");
    if (!chain) throw fail(503, "chain reads are off on this server");
    if (b.txHash) {
      const r = await chain.eventIn(b.txHash, "Refunded", t.id);
      if (!r.ev) throw fail(422, r.pending ? "not mined yet" : "that transaction did not refund this task");
      setState(t.id, "refunded", { refund_tx: b.txHash }); event(t.id, "refunded", me, { tx: b.txHash });
      return { task: pub(task(t.id)) };
    }
    const d = await chain.deal(t.id);
    return { due: d.state === "locked" && (await chain.now()) > d.expiry + 86400, dueAt: d.expiry + 86400, tx: chain.refundTx(t.id) };
  });

  // The token CA, once the owner posts it from the local panel (data/token.json). Read on every request: no restart.
  on("GET", "/api/token", async () => {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(cfg.dataDir, "token.json"), "utf8"));
      const ca = /^0x[0-9a-fA-F]{40}$/.test(j.ca || "") ? j.ca : null;
      return { ca, symbol: ca && /^[A-Za-z0-9]{1,12}$/.test(j.symbol || "") ? j.symbol : null };
    } catch { return { ca: null, symbol: null }; }
  });

  on("GET", "/api/stats", async () => {
    const all = q("select * from tasks").all().filter((t) => !cfg.internal.has(t.requester.toLowerCase()));
    const sum = (xs) => xs.reduce((a, t) => a + Number(t.bounty), 0);
    const paid = all.filter((t) => t.state === "paid");
    const atts = q("select a.outcome, a.task_id from attempts a").all().filter((a) => all.some((t) => t.id === a.task_id));
    return {
      tasks: { posted: all.length, open: all.filter((t) => ["open", "requested"].includes(t.state)).length, locked: all.filter((t) => ["working", "checking", "exhausted"].includes(t.state)).length, paid: paid.length, refunded: all.filter((t) => t.state === "refunded").length },
      money: { lockedUsdg: sum(all.filter((t) => ["working", "checking", "exhausted"].includes(t.state))).toFixed(2), paidUsdg: sum(paid).toFixed(2) },
      work: { exploitsSubmitted: atts.length, conditionTrue: atts.filter((a) => a.outcome === "condition-true").length },
      people: { requesters: new Set(all.map((t) => t.requester)).size, workers: new Set(all.map((t) => t.worker).filter(Boolean)).size },
      verdicts: (() => {
        // signed verdicts, and the median seconds from the bounty lock to each task's first verdict
        const ids = new Set(all.map((t) => t.id));
        const ev = q("select at, task_id, kind from events where kind in ('locked','attempt') order by at").all().filter((e) => ids.has(e.task_id));
        const locked = new Map(), first = new Map();
        for (const e of ev) { if (e.kind === "locked" && !locked.has(e.task_id)) locked.set(e.task_id, e.at); if (e.kind === "attempt" && !first.has(e.task_id)) first.set(e.task_id, e.at); }
        const d = [...first].filter(([id]) => locked.has(id)).map(([id, at]) => at - locked.get(id)).sort((x, y) => x - y);
        const median = d.length ? (d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2) : null;
        return { signed: q("select count(*) n, task_id from attempts where verdict is not null group by task_id").all().filter((r) => ids.has(r.task_id)).reduce((a, r) => a + r.n, 0), medianLockToVerdictSec: median };
      })(),
      recentPayouts: paid.sort((a, b) => b.updated_at - a.updated_at).slice(0, 10).map((t) => ({ id: t.id, bountyUsdg: t.bounty, paidAt: t.updated_at, releaseTx: null })),
      excludesInternalWallets: cfg.internal.size
    };
  });

  // Public record per worker wallet: attempts, outcomes, and what was paid to it.
  on("GET", "/api/workers", async () => {
    const tasks = new Map(q("select id, bounty, state, worker, requester from tasks").all().map((t) => [t.id, t]));
    const by = new Map();
    for (const a of q("select task_id, worker, outcome, created_at from attempts").all()) {
      const t = tasks.get(a.task_id);
      if (!t || cfg.internal.has(t.requester.toLowerCase())) continue;
      const w = by.get(a.worker) || { address: a.worker, attempts: 0, conditionTrue: 0, tasks: new Set(), paidUsdg: 0, lastAt: 0 };
      w.attempts++; w.tasks.add(a.task_id); w.lastAt = Math.max(w.lastAt, a.created_at);
      if (a.outcome === "condition-true") { w.conditionTrue++; if (t.state === "paid" && same(t.worker, a.worker)) w.paidUsdg += Number(t.bounty); }
      by.set(a.worker, w);
    }
    // ranked by what they earned; wallets are not published
    return { workers: [...by.values()].map((w) => ({ ...w, address: "", tasks: w.tasks.size, paidUsdg: w.paidUsdg.toFixed(2) })).sort((a, b) => Number(b.paidUsdg) - Number(a.paidUsdg) || b.conditionTrue - a.conditionTrue) };
  });

  // ---------- http ----------
  const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
  const readBody = (req) => new Promise((ok, no) => { let s = ""; req.on("data", (d) => { s += d; if (s.length > 3_500_000) { no(fail(413, "body too large")); req.destroy(); } }); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(fail(400, "bad json")); } }); });
  const STATIC = fs.existsSync(path.join(ROOT, "web", "out")) ? path.join(ROOT, "web", "out") : path.join(ROOT, "public");
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain", ".woff2": "font/woff2", ".ico": "image/x-icon", ".json": "application/json", ".xml": "application/xml; charset=utf-8" };

  async function handle(req, res) {
    const url = new URL(req.url, cfg.origin);
    const p = url.pathname;
    try {
      if (p.startsWith("/api/")) {
        sweep();
        if (req.method === "POST") {
          // cookies are SameSite=Lax; also refuse cross-site POSTs outright
          const origin = req.headers.origin;
          if (origin && origin !== cfg.origin) throw fail(403, "cross-site request");
        }
        for (const r of routes) {
          if (r.method !== req.method) continue;
          const m = r.re.exec(p);
          if (!m) continue;
          const b = req.method === "POST" ? await readBody(req) : {};
          return send(res, 200, await r.fn(req, res, b, url, m.groups || {}));
        }
        return send(res, 404, { error: "not found" });
      }
      // shared browser code: the sealing library is served as-is so the page seals with the same code we test
      if (p === "/core/sealing.mjs" || p === "/core/terms.mjs") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(fs.readFileSync(path.join(ROOT, p))); }
      let f = path.join(STATIC, p.endsWith("/") ? p + "index.html" : p);
      // static export pages: /app/post and /app/post/ -> app/post.html
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { const bare = path.join(STATIC, p.replace(/\/+$/, "")) + ".html"; if (fs.existsSync(bare)) f = bare; }
      if (f.startsWith(STATIC) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { "content-type": TYPES[path.extname(f)] || (/(opengraph|twitter)-image$/.test(f) ? "image/png" : "application/octet-stream") }); return res.end(fs.readFileSync(f)); }
      send(res, 404, { error: "not found" });
    } catch (e) {
      if (!e.status) console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : "server error" });
    }
  }
  // A true verdict whose release did not go out (the arbiter's signer had no gas, the RPC hiccuped) is tried again
  // here, so the hunter gets paid without anyone pressing a button once the signer can pay for gas.
  let settling = false;
  async function settleStuck(log = () => {}) {
    if (settling || cfg.manual || !chain) return;
    settling = true;
    try {
      for (const t of q("select id from tasks where state = 'checking'").all()) {
        const a = q("select * from attempts where task_id = ? and outcome = 'condition-true' order by n desc limit 1").get(t.id);
        if (!a?.verdict) continue;
        const v = JSON.parse(a.verdict);
        try {
          const p = await arbiterPost("/v1/release", { taskId: t.id, attempt: a.n, exploit: v.exploit, signature: v.signature });
          if (p.tx) { q("update attempts set release_tx = ? where task_id = ? and n = ?").run(p.tx, t.id, a.n); setState(t.id, "paid", { release_tx: p.tx }); log(`auto-paid ${t.id} ${p.tx}`); }
          else if (p.already) { setState(t.id, "paid", {}); log(`${t.id} was released by someone else`); }
        } catch (e) { log(`auto-pay ${t.id} waits: ${String(e.message || e).slice(0, 120)}`); }
      }
    } finally { settling = false; }
  }

  return { handle, db, cfg, settleStuck, syncLocks, close: () => db.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = createApp();
  const port = Number(env.APP_PORT || 3700);
  http.createServer(app.handle).listen(port, env.APP_HOST || "127.0.0.1", () => console.log(`${app.cfg.brand} app on :${port}`));
  // payouts are sent by hand from the task page; AUTO_PAY=1 retries them here once the arbiter signer has gas
  setInterval(() => app.syncLocks(console.log).catch(() => {}), 30_000).unref();
  if (env.AUTO_PAY === "1") setInterval(() => app.settleStuck(console.log).catch(() => {}), 60_000).unref();
}
