"use client";
// Shared landing bits: section header, glossary terms, copyable hashes, a toast, segmented tabs, a disclosure.
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GLOSSARY } from "@/lib/glossary";
import { RUN } from "@/lib/run";
import { Decrypt, Reveal, SplitHeading } from "../motion/primitives";
import { scrollToHash } from "../SmoothScroll";

/** Number + heading on the left, lede on the right, one row. `small` for secondary sections. */
export function SectionHead({ n, title, lede, small = false, className = "" }: { n?: string; title: string[]; lede?: React.ReactNode; small?: boolean; className?: string }) {
  return (
    <div className={`flex flex-col justify-between gap-5 md:flex-row md:items-end ${className}`}>
      <div>
        {n && <p className="eyebrow">{n} —</p>}
        <SplitHeading lines={title} className={`display text-ink ${n ? "mt-3" : ""} ${small ? "text-[clamp(20px,2vw,28px)]" : "text-[clamp(24px,2.6vw,36px)]"}`} />
      </div>
      {lede && <Reveal as="p" delay={120} className="max-w-[460px] text-[14.5px] leading-[1.65] text-ink2">{lede}</Reveal>}
    </div>
  );
}

/**
 * Editorial layout (≥1024px): a sticky header in the left three columns (number, heading, lede, sub-index),
 * the content in the right nine. Below 1024px the stacked SectionHead comes back.
 */
export function Editorial({ n, title, lede, index, children, stacked = true, className = "" }: { n: string; title: string[]; lede?: React.ReactNode; index?: React.ReactNode; children: React.ReactNode; stacked?: boolean; className?: string }) {
  return (
    <div className={`mx-auto max-w-[1200px] lg:grid lg:grid-cols-12 lg:gap-x-10 ${className}`}>
      {stacked && <div className="mb-8 lg:hidden"><SectionHead n={n} title={title} lede={lede} /></div>}
      <div className="hidden lg:col-span-3 lg:block">
        <div className="sticky top-[96px]">
          <p className="eyebrow">{n} —</p>
          <h2 className="display mt-3 text-[clamp(20px,1.75vw,25px)] leading-[1.18] text-ink"><Decrypt lines={title} /></h2>
          {lede && <p className="mt-4 text-[13px] leading-[1.6] text-ink3">{lede}</p>}
          {index}
        </div>
      </div>
      <div className="min-w-0 lg:col-span-9">{children}</div>
    </div>
  );
}

/**
 * The sub-index under an editorial header. Tab mode (value + onChange): it is the tab control for that section.
 * Scroll mode (targets): it lights the part in view and scrolls to a part on click.
 */
export function SubIndex<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value?: T; onChange?: (v: T) => void; label: string }) {
  const [seen, setSeen] = useState<T | null>(null);
  const scroll = !onChange;
  useEffect(() => {
    if (!scroll) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setSeen(e.target.id as T); }), { rootMargin: "-35% 0px -60% 0px" });
    items.forEach((it) => { const el = document.getElementById(it.id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [scroll, items.map((i) => i.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const on = scroll ? seen : value;
  return (
    <nav aria-label={label} className="mt-6">
      <ul className="border-l border-white/10">
        {items.map((it) => (
          <li key={it.id}>
            <button type="button" aria-pressed={!scroll ? on === it.id : undefined} aria-current={scroll && on === it.id ? "location" : undefined}
              onClick={() => (onChange ? onChange(it.id) : scrollToHash(`#${it.id}`))}
              className={`mono -ml-px block border-l py-1 pl-3 text-left text-[11px] transition-colors duration-300 ${on === it.id ? "border-white/80 text-ink" : "border-transparent text-ink3 hover:text-ink2"}`}>
              {it.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Demo areas: a thin crosshair cursor and its coordinates inside the panel, in mono. Fine pointers only. */
export function Crosshair({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const tag = useRef<HTMLSpanElement>(null);
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = tag.current;
    if (!t || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round(e.clientX - r.left), y = Math.round(e.clientY - r.top);
    t.textContent = `x ${String(x).padStart(3, "0")} · y ${String(y).padStart(3, "0")}`;
    t.style.transform = `translate3d(${x + 12}px, ${y + 14}px, 0)`;
    t.style.opacity = "1";
  };
  return (
    <div className={`xhair relative ${className}`} onPointerMove={move} onPointerLeave={() => { if (tag.current) tag.current.style.opacity = "0"; }}>
      {children}
      <span ref={tag} aria-hidden="true" className="mono pointer-events-none absolute left-0 top-0 z-20 whitespace-nowrap bg-[#07080a]/80 px-1 text-[9.5px] text-ink3 opacity-0" />
    </div>
  );
}

/* ---------- toast ---------- */
let pushToast: ((s: string) => void) | null = null;
export const toast = (s: string) => pushToast?.(s);
export function Toaster() {
  const [msg, setMsg] = useState<{ s: string; k: number } | null>(null);
  useEffect(() => {
    let t = 0;
    pushToast = (s) => { setMsg({ s, k: Date.now() }); clearTimeout(t); t = window.setTimeout(() => setMsg(null), 1600); };
    return () => { pushToast = null; clearTimeout(t); };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] -translate-x-1/2" role="status" aria-live="polite">
      {msg && <span key={msg.k} className="mono block animate-[slidein_.35s_cubic-bezier(0.22,1,0.36,1)] rounded-[4px] border border-white/15 bg-[#0a0b0d]/90 px-3 py-2 text-[11px] text-ink backdrop-blur-md">{msg.s}</span>}
    </div>
  );
}

/* ---------- popover used by terms, hashes and chips ---------- */
// Rendered into <body> at a fixed spot, so no clipping parent or transformed ancestor can cut it off.
export function Pop({ trigger, children, wide = false }: { trigger: React.ReactElement; children: React.ReactNode; wide?: boolean }) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 140;
    setAt({ x: Math.min(innerWidth - 16, Math.max(16, r.left + r.width / 2)), y: below ? r.bottom + 8 : r.top - 8, below });
  };
  const hide = () => setAt(null);
  useEffect(() => { if (!at) return; window.addEventListener("scroll", hide, { passive: true }); return () => window.removeEventListener("scroll", hide); }, [at]);
  return (
    <span ref={ref} className="relative inline" onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} aria-describedby={at ? id : undefined}>
      {trigger}
      {at && typeof document !== "undefined" && createPortal(
        <span id={id} role="tooltip" style={{ left: at.x, top: at.y, transform: `translate(-50%, ${at.below ? "0" : "-100%"})` }}
          className={`mono pointer-events-none fixed z-[70] animate-[popin_.22s_cubic-bezier(0.22,1,0.36,1)] rounded-[2px] border border-white/15 bg-[#0a0b0d]/95 px-3 py-2 text-left text-[11px] normal-case leading-[1.55] tracking-normal text-ink2 backdrop-blur-md ${wide ? "w-max max-w-[min(560px,86vw)] break-all" : "w-[260px] max-w-[86vw]"}`}>{children}</span>,
        document.body)}
    </span>
  );
}

/** A glossary word: dotted underline, definition on hover or focus. */
export function Term({ k, children }: { k: string; children?: React.ReactNode }) {
  const def = GLOSSARY[k];
  if (!def) return <>{children ?? k}</>;
  return <Pop trigger={<span tabIndex={0} className="term cursor-help">{children ?? k}</span>}><span className="block text-ink">{k}</span>{def}</Pop>;
}

const TERM_RE = new RegExp(`\\b(${Object.keys(GLOSSARY).sort((a, b) => b.length - a.length).map((k) => k.replace(/[-]/g, "\\-")).join("|")})\\b`, "g");
/** Wraps the first occurrence of each glossary term in a plain string. */
export function withTerms(text: string) {
  const seen = new Set<string>();
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TERM_RE)) {
    const k = m[1];
    if (seen.has(k) || (k === "box" && seen.has("sealed box"))) continue;
    seen.add(k);
    out.push(text.slice(last, m.index), <Term key={m.index} k={k}>{k}</Term>);
    last = m.index! + k.length;
  }
  out.push(text.slice(last));
  return out;
}

/** A hash or address: full value on hover, click to copy. */
export function Hash({ v, children, className = "" }: { v: string; children?: React.ReactNode; className?: string }) {
  const copy = () => navigator.clipboard?.writeText(v).then(() => toast(`copied ${v.length > 20 ? v.slice(0, 10) + "…" + v.slice(-6) : v}`)).catch(() => {});
  return (
    <Pop wide trigger={<button type="button" onClick={copy} aria-label={`Copy ${v}`} className={`hash cursor-copy ${className}`}>{children ?? v}</button>}>
      <span className="text-ink">{v}</span><span className="mt-1 block text-ink3">click to copy</span>
    </Pop>
  );
}

// short forms used across the page, mapped back to the full values of the real run
const FULL: string[] = [RUN.commitment, RUN.arbiterKey, RUN.termsBox.to, RUN.termsBox.epk].filter(Boolean);
const resolve = (s: string) => {
  if (!s.includes("…")) return FULL.find((f) => f.toLowerCase() === s.toLowerCase()) || s;
  const [a, b] = s.split("…");
  return FULL.find((f) => f.toLowerCase().startsWith(a.toLowerCase()) && f.toLowerCase().endsWith(b.toLowerCase())) || s;
};
const HASH_RE = /0x[0-9a-fA-F]{4,}(?:…[0-9a-fA-F]{3,})?|\b[0-9a-f]{6,}…[0-9a-f]{3,}\b|\b[0-9a-f]{16}\b/g;
/** Makes every hash in a line hoverable and copyable. */
export function linkHashes(line: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(HASH_RE)) {
    out.push(line.slice(last, m.index), <Hash key={m.index} v={resolve(m[0])}>{m[0]}</Hash>);
    last = m.index! + m[0].length;
  }
  out.push(line.slice(last));
  return <Fragment>{out}</Fragment>;
}

/* ---------- segmented tabs with a sliding pill ---------- */
export function SegTabs<T extends string>({ items, value, onChange, label, className = "", vertical = false }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; className?: string; vertical?: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const i = items.findIndex((t) => t.id === value);
  useLayoutEffect(() => {
    const measure = () => { const b = refs.current[i]; if (b) setBox({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }); };
    measure();
    const ro = new ResizeObserver(measure);
    refs.current.forEach((b) => b && ro.observe(b));
    return () => ro.disconnect();
  }, [i, items.length]);
  const key = (e: React.KeyboardEvent) => {
    const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    const k = (i + next + items.length) % items.length;
    onChange(items[k].id); refs.current[k]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} aria-orientation={vertical ? "vertical" : "horizontal"} onKeyDown={key}
      className={`relative flex max-w-full gap-1 rounded-[2px] border border-white/10 p-1 ${vertical ? "flex-col" : "overflow-x-auto [scrollbar-width:none]"} ${className}`}>
      <span aria-hidden="true" className="absolute left-0 top-0 rounded-[2px] bg-white/[0.1] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ width: box.w, height: box.h, transform: `translate3d(${box.x}px, ${box.y}px, 0)` }} />
      {items.map((t, k) => (
        <button key={t.id} ref={(e) => { refs.current[k] = e; }} role="tab" type="button" aria-selected={k === i} tabIndex={k === i ? 0 : -1} onClick={() => onChange(t.id)}
          className={`relative whitespace-nowrap rounded-[2px] px-2.5 py-2 text-[12px] sm:px-3 transition-colors duration-300 ${vertical ? "text-left" : "flex-1"} ${k === i ? "text-ink" : "text-ink3 hover:text-ink2"}`}>{t.label}</button>
      ))}
    </div>
  );
}

/** A disclosure whose body animates its height (grid rows), closed by default. */
export function Disclosure({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="mono flex items-center gap-2 text-[11.5px] text-ink2 transition-colors hover:text-ink">
        <svg className={`transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${open ? "rotate-45" : ""}`} width="10" height="10" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="1.4" /></svg>
        {label}
      </button>
      <div id={id} className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="overflow-hidden" inert={!open}>{children}</div>
      </div>
    </div>
  );
}

/* ---------- engine data, fetched once per page ---------- */
export interface EngineConfig { payout?: "escrow" | "manual"; escrow: string | null; usdg: string | null; chainId: number; feeBps: number | null; maxBountyUsdg: number; explorerUrl: string | null; limits?: { maxAttempts: number; minHours: number; maxHours: number } }
export interface EngineStats { tasks: { posted: number; open: number; paid: number }; money: { paidUsdg: string }; verdicts?: { signed: number; medianLockToVerdictSec: number | null }; recentPayouts: { id: string; bountyUsdg: string; paidAt: number; releaseTx: string | null }[] }
const cache: Record<string, Promise<unknown>> = {};
const getJson = <T,>(u: string) => (cache[u] ??= fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as Promise<T | null>;
export function useEngine<T>(u: "/api/config" | "/api/stats" | "/api/arbiter") {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => { let on = true; getJson<T>(u).then((j) => on && setV(j)); return () => { on = false; }; }, [u]);
  return v;
}

/** True when the engine pays bounties by hand (no escrow contract). Null until the config arrives. */
export function useManual() { const c = useEngine<EngineConfig>("/api/config"); return c ? c.payout === "manual" : null; }

/** The fee, the same way everywhere: live rate from the engine, and the cap the contract enforces. */
export function FeeLine({ bps }: { bps: number | null | undefined }) {
  return <>{bps != null && <>{(bps / 100).toFixed(2)}% · </>}<Term k="hard cap 3% on-chain" /></>;
}
