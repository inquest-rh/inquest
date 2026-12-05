"use client";
import Link from "next/link";
import { StateMark, ago } from "./ui";

export interface TaskRow { id: string; state: string; summary: string; bountyUsdg: string; attemptsUsed: number; maxAttempts: number; requester: string; worker: string | null; updatedAt: number; deadlineHours: number }

const YOUR_TURN = ["requested", "approved", "checking"];

/** Bounties as cards: name, status in colour, reward. "worker" = your own bounties, so the ones waiting on you lead. */
export function TaskTable({ rows, who = "requester" }: { rows: TaskRow[]; who?: "requester" | "worker" | "none" }) {
  const mine = who === "worker";
  const list = mine ? [...rows].sort((a, b) => Number(YOUR_TURN.includes(b.state)) - Number(YOUR_TURN.includes(a.state))) : rows;
  return (
    <ul className="space-y-2">
      {list.map((t) => {
        const turn = mine && YOUR_TURN.includes(t.state);
        return (
          <li key={t.id}>
            <Link href={`/app/task?id=${t.id}`} className={`group grid grid-cols-[1fr_auto] items-center gap-4 rounded-[2px] border px-5 py-4 transition-colors ${turn ? "border-white/40 bg-white/[0.04] hover:bg-white/[0.07]" : "border-white/10 hover:border-white/25 hover:bg-white/[0.02]"}`}>
              <div className="min-w-0">
                <p className="truncate text-[15px] text-ink">{t.summary}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1"><StateMark state={t.state} /><span className="mono text-[11px] text-ink3">{ago(t.updatedAt)}</span></div>
              </div>
              <div className="flex items-center gap-5">
                <span className={`text-[18px] font-medium tabular-nums ${t.state === "paid" ? "text-paid" : "text-ink"}`}>{t.bountyUsdg}<span className="mono ml-1 text-[11px] text-ink3">USDG</span></span>
                <span className={turn ? "btn btn-white btn-sm" : "mono text-[12px] text-ink3 group-hover:text-ink"}>{turn ? "Your turn →" : "→"}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
