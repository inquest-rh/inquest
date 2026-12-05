"use client";
// Small motion primitives. Hidden start states only apply under html.js (set before paint), so without JS
// everything is visible; prefers-reduced-motion shows the end state at once (see globals.css).
import { createElement, useEffect, useRef, useState } from "react";
import { COUNT, MAGNET, REVEAL, SCRAMBLE, easeOut, reduced } from "@/lib/anim";

/** Calls back once when the element first enters the viewport. */
export function useInViewOnce<T extends Element>(margin = REVEAL.rootMargin) {
  const ref = useRef<T>(null);
  const [inView, setIn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setIn(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);
  return [ref, inView] as const;
}

/** Fades its child block up once. `delay` in ms. */
export function Reveal({ children, delay = 0, as = "div", className = "" }: { children: React.ReactNode; delay?: number; as?: string; className?: string }) {
  const [ref, inView] = useInViewOnce<HTMLElement>();
  return createElement(as, { ref, "data-reveal": "", "data-in": inView || undefined, className, style: { "--d": `${delay}ms` } as React.CSSProperties }, children);
}

/** A heading whose lines rise out of a mask, one after another. */
export function SplitHeading({ lines, className = "", as = "h2", lightFrom = 1 }: { lines: string[]; className?: string; as?: string; lightFrom?: number }) {
  const [ref, inView] = useInViewOnce<HTMLElement>();
  return createElement(as, { ref, className, "data-lines": "", "data-in": inView || undefined },
    lines.map((l, i) => (
      <span key={i} className="block overflow-hidden pb-[0.08em]">
        <span className={`line block ${i >= lightFrom ? "font-light text-ink/70" : ""}`} style={{ "--i": i } as React.CSSProperties}>{l}</span>
      </span>
    )));
}

/** Counts a number up to `value` once in view, and tweens to new values after that. */
export function CountUp({ value, decimals = 0, from = 0, ms = COUNT.ms, live = false, className = "" }: { value: number; decimals?: number; from?: number; ms?: number; live?: boolean; className?: string }) {
  const [ref, inView] = useInViewOnce<HTMLSpanElement>();
  const shown = useRef(from);
  const [text, setText] = useState(from.toFixed(decimals));
  useEffect(() => {
    if (!inView) return;
    if (reduced()) { shown.current = value; setText(value.toFixed(decimals)); return; }
    const a = shown.current, t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      shown.current = a + (value - a) * easeOut(p);
      setText(shown.current.toFixed(decimals));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, inView, live, decimals, ms]);
  return <span ref={ref} className={`tabular-nums ${className}`} aria-label={value.toFixed(decimals)}>{text}</span>;
}

const GLYPHS = "abcdef0123456789+/=";
/** Resolves `text` from noise, left to right, once per new text. Screen readers get the final text. */
export function Scramble({ text, ms = SCRAMBLE.ms, className = "", as = "span", style }: { text: string; ms?: number; className?: string; as?: string; style?: React.CSSProperties }) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    if (reduced()) { setOut(text); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms), edge = Math.floor(easeOut(p) * text.length);
      let s = text.slice(0, edge);
      for (let i = edge; i < text.length; i++) s += /\s|[{}":,]/.test(text[i]) ? text[i] : GLYPHS[(i * 7 + Math.floor(now / 40)) % GLYPHS.length];
      setOut(s);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, ms]);
  return createElement(as, { className, style }, <><span aria-hidden="true">{out}</span><span className="sr-only">{text}</span></>);
}

/** Pulls its child a few pixels toward the cursor. Off for touch and reduced motion. */
export function Magnetic({ children, px = MAGNET.px }: { children: React.ReactNode; px?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || reduced()) return;
    const r = el.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * 2, y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    el.style.transform = `translate3d(${(x * px).toFixed(1)}px, ${(y * px).toFixed(1)}px, 0)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ""; };
  return <span ref={ref} onPointerMove={move} onPointerLeave={leave} className="inline-block transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]">{children}</span>;
}

/** The id of the section that holds the middle of the viewport. */
export function useActiveSection(ids: string[]) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => seen.set(e.target.id, e.isIntersecting));
      setActive(ids.find((id) => seen.get(id)) ?? null);
    }, { rootMargin: "-45% 0px -54% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  return active;
}

const HEX = "0123456789abcdef";
/**
 * A heading that resolves from random hex to its text, left to right, once it enters (~400 ms). Each word is a
 * nowrap box and each letter keeps its own width, so nothing shifts. Reduced motion: plain text.
 */
export function Decrypt({ lines, lightFrom = 1, ms = 400 }: { lines: string[]; lightFrom?: number; ms?: number }) {
  const [ref, inView] = useInViewOnce<HTMLSpanElement>();
  const [t, setT] = useState(0);
  const [f, setF] = useState(0); // frame count: picks the hex glyphs, same on server and client at 0
  useEffect(() => {
    if (!inView) return;
    if (reduced()) { setT(1); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => { const p = Math.min(1, (now - t0) / ms); setT(p); setF((x) => x + 1); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, ms]);
  const total = lines.join("").replace(/ /g, "").length || 1;
  let idx = 0;
  return (
    <span ref={ref}>
      <span className="sr-only">{lines.join(" ")}</span>
      {lines.map((l, i) => (
        <span key={i} aria-hidden="true" className={`block ${i >= lightFrom ? "font-light text-ink/70" : ""}`}>
          {l.split(" ").map((w, wi) => (
            <span key={wi}>
              {wi > 0 && " "}
              <span className="inline-block whitespace-nowrap">
                {[...w].map((ch, ci) => {
                  const done = t >= 1 || (idx++ + 1) / total <= t;
                  return (
                    <span key={ci} className="relative inline-block">
                      <span style={{ opacity: done ? 1 : 0 }}>{ch}</span>
                      {!done && <span className="mono absolute inset-0 flex items-center justify-center text-[0.62em] text-ink3">{HEX[(idx * 7 + f * 5) % 16]}</span>}
                    </span>
                  );
                })}
              </span>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}
