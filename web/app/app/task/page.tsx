"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { formatUnits } from "ethers";
import { api, msg, onChain, ready, useSession } from "@/lib/app/session";
import { Btn, Notice, Outcome, Panel, STATE, StateMark, TONE, Tx, ago, field, label, short, useLoad, when } from "@/components/app/ui";

interface Task { id: string; state: string; requester: string; bountyUsdg: string; maxAttempts: number; attemptsUsed: number; deadlineHours: number; summary: string; commitment: string; chainId: number; dealId: string | null; escrow: string | null; expiresAt: number | null; payout: "escrow" | "manual"; worker: string | null; lockTx: string | null; releaseTx: string | null; refundTx: string | null; createdAt: number; updatedAt: number }
interface Attempt { n: number; worker: string; outcome: string; releaseTx: string | null; createdAt: number; verdict: { outcome: string; signature: string; exploit: string; terms: string } | null }
interface View { task: Task & { hunters?: number }; role: "requester" | "worker" | "viewer"; attempts: Attempt[]; you?: { asked: boolean; approved: boolean; attemptsUsed: number; attemptsLeft: number }; requests?: { worker: string; workerKey: string; createdAt: number; approved?: boolean; attemptsUsed?: number }[] }
interface Lock { escrow: string; usdg: string; dealId: string; payee: string; amount: string; fee: string; expiry: number; terms: string; txs: { to: string; data: string }[] }

/* The task as one track: five stops, who acts at each, and the colour of where it is now. */
const TRACK = [
  { name: "Posted", who: "you" },
  { name: "Joined", who: "hunter" },
  { name: "Locked", who: "you" },
  { name: "Checked", who: "checker" },
  { name: "Paid", who: "hunter" }
];
const AT: Record<string, number> = { open: 1, requested: 1, approved: 2, working: 3, checking: 4, paid: 5, exhausted: 3, refunded: 3, cancelled: 1 };

function Track({ state }: { state: string }) {
  const at = AT[state] ?? 0;
  const tone = TONE[(STATE[state] || { tone: "off" }).tone];
  const ended = ["exhausted", "refunded", "cancelled"].includes(state);
  return (
    <ol className="relative grid grid-cols-5">
      {TRACK.map((s, i) => {
        const done = i < at || state === "paid", now = i === at && !ended && state !== "paid";
        return (
          <li key={s.name} className="relative min-w-0 pr-2">
            {i < TRACK.length - 1 && <span className={`absolute left-[14px] right-0 top-[7px] h-px ${i < at ? "bg-white/60" : "bg-white/12"}`} />}
            <span className={`relative z-[1] flex h-[15px] w-[15px] items-center justify-center rounded-full border ${done ? (state === "paid" ? "border-paid bg-paid" : "border-white bg-white") : now ? `border-current ${tone}` : "border-white/20 bg-[#09090b]"}`}>
              {now && <i className={`dot dot-live h-[7px] w-[7px] ${tone}`} />}
              {done && <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="#07080a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </span>
            <p className={`mt-3 truncate text-[13px] ${done || now ? "text-ink" : "text-ink3"}`}>{s.name}</p>
            <p className="mono mt-0.5 truncate text-[10.5px] text-ink3">{s.who}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** What happens now, in one sentence, and the one button when it is your turn. */
function Now({ v, act }: { v: View; act: ReturnType<typeof useAct> }) {
  const t = v.task, isReq = v.role === "requester";
  const waiting = v.requests?.find((r) => !r.approved);
  const total = (Number(t.bountyUsdg) * 1.005).toFixed(2);
  const approveAndLock = async (worker?: string) => {
    if (worker) await (await ready()).approve(t.id, worker);
    await onChain();
    await (await ready()).lock(t.id);
  };
  const go = (label: string, fn: () => Promise<any>, done: string) =>
    <Btn disabled={!!act.busy} onClick={() => act.run("go", fn, done)}>{act.busy === "go" ? "Confirm in your wallet…" : label}</Btn>;
  let title = "", line = "", btn: React.ReactNode = null;
  switch (t.state) {
    case "open": title = "Waiting for a hunter"; line = isReq ? "Usually under a minute. This page updates by itself." : "Open for hunters."; break;
    case "requested":
      if (isReq && waiting) { title = "A hunter wants to try"; line = `Lock ${total} USDG to let it start. The escrow holds it: it can only go to this hunter if a bug is proven, or back to you. We can't touch it.`; btn = go(`Approve and lock ${total} USDG`, () => approveAndLock(waiting.worker), "Locked. The hunter is on it."); }
      else { title = "A hunter asked to try"; line = "Waiting for the owner to approve."; }
      break;
    case "approved":
      if (isReq) { title = "Lock the reward"; line = `${total} USDG goes into the escrow. Only the hunter (bug proven) or you (no bug) can ever receive it.`; btn = go(`Lock ${total} USDG`, () => approveAndLock(), "Locked. The hunter is on it."); }
      else { title = "Approved"; line = "Waiting for the owner to lock the reward."; }
      break;
    case "working": title = "The hunter is attacking"; line = isReq ? `Nothing to do. No bug by ${when(t.expiresAt)}? Your money comes back.` : `Deadline ${when(t.expiresAt)}.`; break;
    case "checking":
      title = "Bug found"; line = isReq ? `Proven twice. ${t.bountyUsdg} USDG is ready for the hunter.` : `Proven twice. ${t.bountyUsdg} USDG is ready. Anyone can send it, including you, the hunter.`;
      btn = go("Pay the hunter", async () => { await onChain(); await (await ready()).release(t.id); }, "Paid.");
      break;
    case "paid": title = `Paid ${t.bountyUsdg} USDG`; line = "The bug was proven and the hunter was paid on chain."; break;
    case "exhausted": title = "No bug found"; line = "Every try failed. The reward goes back to the owner."; break;
    case "refunded": title = "Refunded"; line = "The reward went back to the owner."; break;
    case "cancelled": title = "Cancelled"; line = "Nothing was locked."; break;
  }
  const tone = TONE[(STATE[t.state] || { tone: "off" }).tone];
  return (
    <div className="mt-8 border-t border-white/10 pt-7">
      <h2 className={`flex items-center gap-3 text-[26px] font-medium tracking-[-0.01em] ${tone}`}><span className="text-ink">{title}</span></h2>
      <p className="mt-2 max-w-[560px] text-[15px] leading-[1.6] text-ink2">{line}</p>
      {btn && <div className="mt-6">{btn}</div>}
    </div>
  );
}

function useAct(reload: () => void) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const run = async (name: string, fn: () => Promise<any>, done?: string | ((r: any) => string)) => {
    setBusy(name); setErr(""); setOk("");
    try { const r = await fn(); if (done) setOk(typeof done === "function" ? done(r) : done); reload(); } catch (e) { setErr(msg(e)); } finally { setBusy(""); }
  };
  return { busy, err, ok, run };
}

function TaskView({ id }: { id: string }) {
  const s = useSession();
  const { data: v, error, reload } = useLoad<View>(() => api("GET", `/api/tasks/${id}`), [id, s.address]);
  const act = useAct(reload);
  const [terms, setTerms] = useState<{ source: string; condition: unknown; scenarioEth: string } | null>(null);
  const [details, setDetails] = useState<any[] | null>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const [exploit, setExploit] = useState("");
  const [refund, setRefund] = useState<{ due: boolean; dueAt: number } | null>(null);
  // the page follows the task by itself while someone else is acting
  const st = v?.task.state;
  useEffect(() => {
    if (!st || !["open", "requested", "working", "checking"].includes(st)) return;
    const i = setInterval(() => { if (!act.busy) reload(); }, 8000);
    return () => clearInterval(i);
  }, [st, act.busy, reload]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!v) return <p className="mono text-[12px] text-ink3">loading task…</p>;
  const t = v.task;
  const me = s.address?.toLowerCase();
  const isReq = v.role === "requester";
  const manual = t.payout === "manual";
  const canAsk = !isReq && !v.you?.asked && ["open", "requested", ...(manual ? ["working"] : [])].includes(t.state) && me !== t.requester.toLowerCase();
  const lost = manual && v.role === "worker" && ["checking", "paid"].includes(t.state) && t.worker?.toLowerCase() !== me;
  const usdg = (u: string) => Number(formatUnits(u, 6)).toFixed(2);

  const roleTag = v.role === "requester" ? "your bounty" : v.role === "worker" ? "you are hunting this" : "public view";
  const tries = manual ? `${t.attemptsUsed}` : `${t.attemptsUsed} / ${t.maxAttempts}`;

  return (
    <div className="mx-auto max-w-[880px]">
      {/* header: what it is, and its status in colour */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="mono text-[11px] text-ink3">{roleTag}</p>
        <StateMark state={t.state} />
      </div>
      <h1 className="mt-3 text-[clamp(24px,3vw,34px)] font-medium leading-[1.2] tracking-[-0.01em] text-ink">{t.summary}</h1>

      {/* the big three numbers */}
      <dl className="mt-6 grid grid-cols-3 border-y border-white/10">
        {[["reward", `${t.bountyUsdg} USDG`, t.state === "paid" ? "text-paid" : "text-ink"], ["tries used", tries, "text-ink"], ["time limit", `${t.deadlineHours} h`, "text-ink"]].map(([k, val, c], i) => (
          <div key={k} className={`py-4 ${i ? "border-l border-white/10 pl-5" : ""}`}>
            <dt className="mono text-[10.5px] uppercase tracking-[0.12em] text-ink3">{k}</dt>
            <dd className={`mt-1.5 text-[22px] font-medium tracking-[-0.01em] ${c}`}>{val}</dd>
          </div>
        ))}
      </dl>

      {/* the track, and what to do now */}
      <section className="mt-6 rounded-[2px] border border-white/12 bg-[#09090b] p-6 sm:p-8">
        <Track state={t.state} />
        {!manual && <Now v={v} act={act} />}
      </section>

      <div className="mt-4 space-y-4">
        {act.err && <Notice kind="error">{act.err}</Notice>}
        {act.ok && <Notice kind="ok">{act.ok}</Notice>}

        {/* ---------- requester, rare cases ---------- */}
        {isReq && (manual ? (["open", "requested", "approved", "working"].includes(t.state)) : (v.requests?.length || 0) > 1 && ["requested", "approved"].includes(t.state)) && (
          <Panel title="Hunters who asked" note={`${v.requests?.length || 0}`}>
            {!v.requests?.length ? <p className="text-[13.5px] text-ink2">Nobody yet.</p> : (
              <ul className="divide-y divide-white/[0.07]">
                {v.requests.map((r) => {
                  const chosen = manual ? !!r.approved : t.worker?.toLowerCase() === r.worker.toLowerCase();
                  return (
                    <li key={r.worker} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div><span className="mono text-[12.5px] text-ink" title={r.worker}>{short(r.worker)}</span><p className="mono text-[11px] text-ink3">asked {ago(r.createdAt)}</p></div>
                      {chosen ? <span className="text-[12.5px] text-paid">✓ approved</span> :
                        <Btn kind="ghost" className="btn-sm" disabled={!!act.busy} onClick={() => act.run("approve", async () => (await ready()).approve(t.id, r.worker), "Approved.")}>{act.busy === "approve" ? "Approving…" : "Approve"}</Btn>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )}

        {isReq && manual && t.state === "approved" && (
          <Panel title="Lock the reward">
            {!lock ? (
              <Btn onClick={() => act.run("plan", async () => { const r = await api<{ lock: Lock | null }>("GET", `/api/tasks/${t.id}/lock`); if (!r.lock) throw new Error("Locking is off on this server."); setLock(r.lock); })}>{act.busy === "plan" ? "Reading…" : "Continue"}</Btn>
            ) : (
              <Btn disabled={!!act.busy} onClick={() => act.run("lock", async () => { await onChain(); await (await ready()).lock(t.id); }, "Locked.")}>{act.busy === "lock" ? "Confirm in your wallet…" : `Lock ${(Number(formatUnits(lock.amount, 6)) + Number(formatUnits(lock.fee, 6))).toFixed(2)} USDG`}</Btn>
            )}
          </Panel>
        )}

        {isReq && !manual && ["working", "exhausted", "checking"].includes(t.state) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-white/10 px-5 py-4">
            <p className="text-[13.5px] text-ink2">No bug by the deadline? Take your money back.</p>
            <div className="flex items-center gap-3">
              {refund && !refund.due && <span className="mono text-[12px] text-ink3">opens {when(refund.dueAt)}</span>}
              {refund?.due
                ? <Btn disabled={!!act.busy} onClick={() => act.run("refund", async () => { await onChain(); await (await ready()).refund(t.id); }, "Refunded.")}>Get my money back</Btn>
                : <button className="chip-btn" disabled={!!act.busy} onClick={() => act.run("refund-check", async () => setRefund(await api("POST", `/api/tasks/${t.id}/refund`, {})))}>{act.busy === "refund-check" ? "Checking…" : "Check refund ↻"}</button>}
            </div>
          </div>
        )}

        {t.state === "checking" && manual && (
          <Notice kind="ok">Bug proven. {t.bountyUsdg} USDG goes to the hunter.</Notice>
        )}

        {/* ---------- hunter ---------- */}
        {canAsk && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[2px] border border-white/25 bg-white/[0.03] px-6 py-5">
            <div><p className="text-[16px] font-medium text-ink">Want to try?</p><p className="mt-1 text-[13.5px] text-ink2">Free. You see the code once the owner approves you.</p></div>
            <Btn disabled={!!act.busy} onClick={() => act.run("ask", async () => (await ready()).request(t.id), "Asked. The code opens here once you are approved.")}>{act.busy === "ask" ? "Asking…" : "Ask to try"}</Btn>
          </div>
        )}

        {!isReq && v.you?.asked && !v.you.approved && ["requested", "working"].includes(t.state) && (
          <Notice>You asked. The code opens here once the owner approves you.</Notice>
        )}

        {lost && <Notice>Another hunter proved a bug first. This bounty is closed.</Notice>}

        {v.role === "worker" && t.state === "working" && (!manual || (v.you?.attemptsLeft ?? 0) > 0) && (
          <Panel title="Send your attack" note={`${manual && v.you ? v.you.attemptsLeft : t.maxAttempts - t.attemptsUsed} tries left`}>
            <label className={label} htmlFor="ex">your Exploit contract</label>
            <textarea id="ex" className={`${field} codeblock min-h-[240px]`} value={exploit} onChange={(e) => setExploit(e.target.value)} spellCheck={false} placeholder={"pragma solidity 0.8.24;\n\ncontract Exploit {\n    function run(address target) external { ... }\n}"} />
            <p className="mt-3 text-[12.5px] text-ink3">Replayed twice. Proven = {t.bountyUsdg} USDG to your wallet.</p>
            <Btn className="mt-4" disabled={!!act.busy || exploit.trim().length < 20} onClick={() => act.run("submit", async () => (await ready()).submit(t.id, exploit), (r) => r.outcome === "condition-true" ? (manual && !r.won ? "Proven, but another hunter got there first." : "Bug proven.") : `Try ${r.attempt}: ${r.outcome === "condition-false" ? "the attack failed" : r.outcome}.`)}>{act.busy === "submit" ? "Replaying twice…" : "Send attack"}</Btn>
          </Panel>
        )}

        {/* ---------- tries ---------- */}
        {v.attempts.length > 0 && (
          <Panel title="Tries">
            <ul className="divide-y divide-white/[0.07]">
              {v.attempts.map((a) => (
                <li key={a.n} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-4"><span className="mono text-[12px] text-ink3">#{a.n}</span><Outcome o={a.outcome} /></div>
                  <span className="mono text-[11px] text-ink3">{a.worker.toLowerCase() === me ? "you" : "hunter"} · {ago(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {/* ---------- receipts ---------- */}
        {!manual && (t.lockTx || t.releaseTx || t.refundTx) && (
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2 rounded-[2px] border border-white/10 px-5 py-4">
            <span className="mono text-[10.5px] uppercase tracking-[0.12em] text-ink3">on chain</span>
            {t.lockTx && <span className="flex items-center gap-2 text-[12.5px] text-ink2">Locked <Tx hash={t.lockTx} /></span>}
            {t.releaseTx && <span className="flex items-center gap-2 text-[12.5px] text-paid"><span className="text-ink2">Paid</span> <Tx hash={t.releaseTx} /></span>}
            {t.refundTx && <span className="flex items-center gap-2 text-[12.5px] text-ink2">Refunded <Tx hash={t.refundTx} /></span>}
          </div>
        )}
        {manual && t.releaseTx && <div className="flex items-center gap-2 rounded-[2px] border border-white/10 px-5 py-4 text-[12.5px] text-ink2">Paid <Tx hash={t.releaseTx} /></div>}

        {/* ---------- everything technical, folded ---------- */}
        <details className="group rounded-[2px] border border-white/10">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-[13px] text-ink2 hover:text-ink">
            Technical details <span className="mono text-[11px] text-ink3 group-open:hidden">show ↓</span><span className="mono hidden text-[11px] text-ink3 group-open:inline">hide ↑</span>
          </summary>
          <div className="space-y-5 border-t border-white/10 px-5 py-5">
            <dl className="mono grid grid-cols-[110px_1fr] gap-y-2 text-[12px]">
              <dt className="text-ink3">task id</dt><dd className="text-ink">{t.id}</dd>
              {isReq && <><dt className="text-ink3">hunter</dt><dd className="text-ink" title={t.worker || ""}>{short(t.worker)}</dd></>}
              <dt className="text-ink3">terms hash</dt><dd className="truncate text-ink" title={t.commitment}>{short(t.commitment, 10, 6)}</dd>
              {t.dealId && <><dt className="text-ink3">deal id</dt><dd className="truncate text-ink" title={t.dealId}>{short(t.dealId, 10, 6)}</dd></>}
              <dt className="text-ink3">posted</dt><dd className="text-ink">{when(t.createdAt)}</dd>
              {t.expiresAt && <><dt className="text-ink3">deadline</dt><dd className="text-ink">{when(t.expiresAt)}</dd></>}
            </dl>
            {v.attempts.some((a) => a.verdict) && (
              <ul className="mono space-y-1 text-[11px] text-ink3">{v.attempts.filter((a) => a.verdict).map((a) => <li key={a.n} className="truncate" title={a.verdict!.signature}>#{a.n} signature {short(a.verdict!.signature, 14, 10)}</li>)}</ul>
            )}
            {(isReq || v.role === "worker") && (
              <div className="flex flex-wrap gap-3">
                {!terms && <button className="chip-btn" disabled={!!act.busy} onClick={() => act.run("open", async () => { const c = await ready(); const { openJSON } = await import("../../../../core/sealing.mjs"); const full = await api<any>("GET", `/api/tasks/${t.id}`); setTerms(await openJSON(c.key!, `task-terms:${t.id}`, full.boxes.terms)); })}>{act.busy === "open" ? "Opening…" : "Open the contract ⧉"}</button>}
                {isReq && v.attempts.length > 0 && !details && <button className="chip-btn" disabled={!!act.busy} onClick={() => act.run("details", async () => setDetails(await (await ready()).runDetails(t.id)))}>{act.busy === "details" ? "Opening…" : "Open run logs ⧉"}</button>}
              </div>
            )}
            {terms && <pre className="codeblock max-h-[420px] overflow-auto rounded-[2px] border border-white/10 bg-[#08090b] p-4 text-ink">{`// rule: ${JSON.stringify(terms.condition)} · setup ${terms.scenarioEth} ETH\n\n${terms.source}`}</pre>}
            {details && <pre className="codeblock max-h-[360px] overflow-auto rounded-[2px] border border-white/10 bg-[#08090b] p-4 text-ink2">{JSON.stringify(details, null, 2)}</pre>}
          </div>
        </details>

        {isReq && ["open", "requested", "approved"].includes(t.state) && (
          <div className="pt-2 text-right">
            <button className="chip-btn" disabled={!!act.busy} onClick={() => act.run("cancel", () => api("POST", `/api/tasks/${t.id}/cancel`, {}), "Cancelled.")}>Cancel bounty, free ×</button>
          </div>
        )}
      </div>
    </div>
  );
}

function Inner() {
  const id = useSearchParams().get("id") || "";
  if (!/^[0-9a-f]{16}$/.test(id)) return <Notice kind="error">No bounty here. Open one from <Link className="underline" href="/app/tasks">My bounties</Link> or <Link className="underline" href="/app/open">Open bounties</Link>.</Notice>;
  return <TaskView id={id} />;
}

export default function TaskPage() {
  return <Suspense fallback={<p className="mono text-[12px] text-ink3">loading…</p>}><Inner /></Suspense>;
}
