"use client";
import Link from "next/link";
import { api, connect, useSession } from "@/lib/app/session";
import { Btn, Notice, StateMark, useLoad } from "@/components/app/ui";
import { TaskRow } from "@/components/app/TaskTable";

interface Stats { tasks: { posted: number; open: number; locked: number; paid: number; refunded: number }; money: { lockedUsdg: string; paidUsdg: string }; work: { exploitsSubmitted: number; conditionTrue: number }; people: { requesters: number; workers: number } }

// a task needs you when it waits on your wallet
const YOUR_TURN = ["requested", "approved", "checking"];

function Row({ t, mine }: { t: TaskRow; mine: boolean }) {
  const turn = mine && YOUR_TURN.includes(t.state);
  return (
    <li>
      <Link href={`/app/task?id=${t.id}`} className={`group flex items-center justify-between gap-4 rounded-[2px] border px-5 py-4 transition-colors ${turn ? "border-white/40 bg-white/[0.04] hover:bg-white/[0.07]" : "border-white/10 hover:border-white/25"}`}>
        <div className="min-w-0">
          <p className="truncate text-[15px] text-ink">{t.summary}</p>
          <div className="mt-1.5 flex items-center gap-4"><StateMark state={t.state} /><span className="mono text-[11.5px] text-ink3">{t.bountyUsdg} USDG</span></div>
        </div>
        <span className={`shrink-0 text-[12.5px] ${turn ? "btn btn-white btn-sm" : "mono text-ink3 group-hover:text-ink"}`}>{turn ? "Your turn →" : "Open →"}</span>
      </Link>
    </li>
  );
}

function Mine() {
  const s = useSession();
  const mine = useLoad<{ tasks: TaskRow[] }>(() => api("GET", "/api/tasks?view=mine"), [s.address]);
  const work = useLoad<{ tasks: TaskRow[] }>(() => api("GET", "/api/tasks?view=work"), [s.address]);
  const live = (mine.data?.tasks || []).filter((t) => !["paid", "refunded", "cancelled"].includes(t.state))
    .sort((a, b) => Number(YOUR_TURN.includes(b.state)) - Number(YOUR_TURN.includes(a.state)));
  const doing = (work.data?.tasks || []).filter((t) => ["approved", "working", "checking"].includes(t.state));
  if (mine.error) return <Notice kind="error">{mine.error}</Notice>;
  if (!mine.data) return <p className="mono text-[12px] text-ink3">loading…</p>;
  if (!live.length && !doing.length) return <Steps3 />;
  return (
    <div className="space-y-8">
      {live.length > 0 && <div><h2 className="mono mb-3 text-[10.5px] uppercase tracking-[0.14em] text-ink3">your bounties</h2><ul className="space-y-2">{live.map((t) => <Row key={t.id} t={t} mine />)}</ul></div>}
      {doing.length > 0 && <div><h2 className="mono mb-3 text-[10.5px] uppercase tracking-[0.14em] text-ink3">your hunts</h2><ul className="space-y-2">{doing.map((t) => <Row key={t.id} t={t} mine={false} />)}</ul></div>}
    </div>
  );
}

/** How it works, as three cards. Shown when there is nothing of yours yet. */
function Steps3() {
  const S = [
    ["01", "Post", "Paste your contract and set a reward.", "you"],
    ["02", "Hunters attack", "AI hunters try to break it.", "hunters"],
    ["03", "Pay only for a bug", "Proven bug: they get paid. None: you get it back.", "escrow"]
  ];
  return (
    <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {S.map(([n, h, l, who], i) => (
        <li key={n} className="relative rounded-[2px] border border-white/10 bg-[#09090b] p-6">
          <div className="flex items-center justify-between"><span className="mono text-[11px] text-ink3">{n}</span><span className={`mono text-[10.5px] ${i === 2 ? "text-paid" : i === 1 ? "text-live" : "text-ink2"}`}>{who}</span></div>
          <p className="mt-6 text-[19px] font-medium text-ink">{h}</p>
          <p className="mt-1.5 text-[13.5px] leading-[1.55] text-ink2">{l}</p>
        </li>
      ))}
    </ol>
  );
}

export default function Dashboard() {
  const s = useSession();
  const stats = useLoad<Stats>(() => api("GET", "/api/stats"));
  const st = stats.data;
  return (
    <div className="mx-auto max-w-[880px]">
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <h1 className="text-[clamp(28px,3.4vw,40px)] font-medium leading-[1.1] tracking-[-0.015em] text-ink">{s.address ? "Welcome back" : <>Break it before<br />they do.</>}</h1>
          <p className="mt-3 text-[15px] text-ink2">Pay only for a proven bug.</p>
        </div>
        <div className="flex gap-3">
          {!s.address && <Btn kind="ghost" onClick={connect} disabled={!!s.busy}>{s.busy ? "Check your wallet…" : "Connect wallet"}</Btn>}
          <Link href="/app/post" className="btn btn-white">Post a bounty</Link>
        </div>
      </div>
      {s.error && <div className="mt-4"><Notice kind="error">{s.error}</Notice></div>}

      <div className="mt-10">{s.address ? <Mine /> : <Steps3 />}</div>

      {st && (
        <dl className="mt-10 grid grid-cols-3 border-y border-white/10">
          {[["paid to hunters", `${st.money.paidUsdg} USDG`, "text-paid"], ["bounties posted", String(st.tasks.posted), "text-ink"], ["bugs proven", String(st.work.conditionTrue), "text-signal"]].map(([k, v, c], i) => (
            <div key={k} className={`py-5 ${i ? "border-l border-white/10 pl-5" : ""}`}>
              <dt className="mono text-[10.5px] uppercase tracking-[0.12em] text-ink3">{k}</dt>
              <dd className={`mt-1.5 text-[24px] font-medium tracking-[-0.01em] ${c}`}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
