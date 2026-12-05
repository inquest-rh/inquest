"use client";
import { api } from "@/lib/app/session";
import { Empty, Notice, PageHead, ago, short, useLoad } from "@/components/app/ui";

interface W { address: string; attempts: number; conditionTrue: number; tasks: number; paidUsdg: string; lastAt: number }

export default function Workers() {
  const { data, error } = useLoad<{ workers: W[] }>(() => api("GET", "/api/workers"));
  return (
    <>
      <PageHead kicker="proof" title="Hunters" sub="Ranked by rewards paid on chain." />
      {error ? <Notice kind="error">{error}</Notice> : !data ? <p className="mono text-[12px] text-ink3">loading…</p> : !data.workers.length ? <Empty>No hunters yet.</Empty> : (
        <ol className="space-y-2">{data.workers.map((w, i) => (
          <li key={w.address} className="grid grid-cols-[40px_1fr_auto] items-center gap-4 rounded-[2px] border border-white/10 px-5 py-4 target:border-white/40">
            <span className={`mono text-[18px] ${i === 0 ? "text-ink" : "text-ink3"}`}>{i + 1}</span>
            <div className="min-w-0">
              <p className="truncate text-[15px] text-ink">Hunter {i + 1}</p>
              <p className="mt-1 flex items-center gap-4 text-[12px] text-ink3"><span className="flex items-center gap-1.5 text-signal"><i className="dot h-[6px] w-[6px]" /><span className="text-ink2">{w.conditionTrue} bug{w.conditionTrue === 1 ? "" : "s"} proven</span></span><span>{w.attempts} {w.attempts === 1 ? "try" : "tries"} · {ago(w.lastAt)}</span></p>
            </div>
            <span className="text-[20px] font-medium tabular-nums text-paid">{w.paidUsdg}<span className="mono ml-1 text-[11px] text-ink3">USDG</span></span>
          </li>))}</ol>
      )}
    </>
  );
}
