"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/lib/app/session";

export const short = (h?: string | null, a = 6, b = 4) => (!h ? "—" : h.length > a + b + 2 ? `${h.slice(0, a)}…${h.slice(-b)}` : h);
export const when = (s?: number | null) => (s ? new Date(s * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const ago = (s: number) => { const d = Math.max(0, Date.now() / 1000 - s); return d < 60 ? "just now" : d < 3600 ? `${Math.round(d / 60)} min ago` : d < 86400 ? `${Math.round(d / 3600)} h ago` : `${Math.round(d / 86400)} d ago`; };

export function PageHead({ kicker, title, sub, right }: { kicker: string; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div>
        <p className="mono text-[11px] text-ink3">{kicker}</p>
        <h1 className="mt-3 text-[clamp(26px,3vw,36px)] font-medium tracking-[-0.01em] text-ink">{title}</h1>
        {sub && <p className="mt-2 max-w-[620px] text-[14.5px] leading-[1.65] text-ink2">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Panel({ title, note, children, className = "" }: { title?: string; note?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-[2px] border border-white/10 bg-[#09090b] ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
          <h2 className="text-[13px] font-medium text-ink">{title}</h2>
          {note && <span className="mono text-right text-[11px] text-ink3">{note}</span>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Btn({ children, onClick, kind = "white", disabled, type = "button", className = "" }: { children: React.ReactNode; onClick?: () => void; kind?: "white" | "ghost"; disabled?: boolean; type?: "button" | "submit"; className?: string }) {
  return <button type={type} onClick={onClick} disabled={disabled} className={`btn ${kind === "white" ? "btn-white" : "btn-ghost"} justify-center disabled:pointer-events-none disabled:opacity-40 ${className}`}>{children}</button>;
}

/** Every state in plain words, with one colour: amber while it runs, red when a bug is proven, green when money arrived. */
export const STATE: Record<string, { text: string; tone: "live" | "you" | "bug" | "paid" | "off" }> = {
  open: { text: "Waiting for a hunter", tone: "live" }, requested: { text: "A hunter asked", tone: "you" }, approved: { text: "Ready to lock", tone: "you" },
  working: { text: "Hunter attacking", tone: "live" }, checking: { text: "Bug found", tone: "bug" }, paid: { text: "Paid", tone: "paid" },
  exhausted: { text: "No bug found", tone: "off" }, refunded: { text: "Refunded", tone: "off" }, cancelled: { text: "Cancelled", tone: "off" }
};
export const TONE = { live: "text-live", you: "text-ink", bug: "text-signal", paid: "text-paid", off: "text-ink3" } as const;
export function StateMark({ state }: { state: string }) {
  const st = STATE[state] || { text: state, tone: "off" as const };
  return (
    <span className={`inline-flex items-center gap-2 text-[12.5px] ${TONE[st.tone]}`}>
      <i className={`dot ${st.tone === "live" || st.tone === "you" ? "dot-live" : ""}`} /><span className="text-ink">{st.text}</span>
    </span>
  );
}

const OUT: Record<string, [string, string]> = {
  "condition-true": ["Bug proven", "text-signal"], "condition-false": ["Attack failed", "text-ink3"], "invalid-exploit": ["Attack did not run", "text-ink3"],
  "invalid-task": ["Task could not start", "text-ink3"], inconsistent: ["Replays disagreed", "text-ink3"]
};
export function Outcome({ o }: { o: string }) {
  const [t, c] = OUT[o] || [o, "text-ink3"];
  return <span className={`inline-flex items-center gap-2 text-[13px] ${c}`}><i className="dot" /><span className="text-ink">{t}</span></span>;
}

export function Tx({ hash, label }: { hash?: string | null; label?: string }) {
  const { cfg } = useSession();
  if (!hash) return <span className="mono text-[12px] text-ink3">—</span>;
  const text = <>{label ? `${label} ` : ""}{short(hash, 10, 6)}</>;
  return cfg?.explorerUrl
    ? <a href={`${cfg.explorerUrl.replace(/\/$/, "")}/tx/${hash}`} target="_blank" rel="noreferrer" className="mono text-[12px] text-ink underline decoration-white/30 underline-offset-4 hover:decoration-white">{text}</a>
    : <span className="mono text-[12px] text-ink2" title={hash}>{text}</span>;
}

export function Copy({ text, label = "copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); })} className="chip-btn">{done ? "Copied ✓" : `${label[0].toUpperCase()}${label.slice(1)} ⧉`}</button>;
}

export function Notice({ kind = "info", children }: { kind?: "info" | "error" | "ok"; children: React.ReactNode }) {
  return <div className={`rounded-[2px] border px-4 py-3 text-[13px] leading-[1.6] ${kind === "error" ? "border-white/30 border-dashed text-ink" : kind === "ok" ? "border-white/40 text-ink" : "border-white/10 text-ink2"}`}>{children}</div>;
}

export function Empty({ children, action }: { children: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-[2px] border border-dashed border-white/15 px-6 py-10 text-center">
      <p className="text-[14px] text-ink2">{children}</p>
      {action && <Link href={action.href} className="btn btn-ghost btn-sm mt-5">{action.label}</Link>}
    </div>
  );
}

/** Fetch JSON on mount and on demand. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => { setLoading(true); fn().then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message)).finally(() => setLoading(false)); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load };
}

export const field = "w-full rounded-[2px] border border-white/10 bg-[#08090b] px-3.5 py-2.5 text-[14px] text-ink outline-none transition-colors placeholder:text-ink3/70 focus:border-white/40";
export const label = "mono mb-2 block text-[11px] text-ink2";
