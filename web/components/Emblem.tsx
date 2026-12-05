"use client";
import { useEffect, useId, useMemo, useRef } from "react";
import { onWorldMove } from "./World";
import { markDetail, markPaths } from "@/lib/mark";
// The mark: a sealed box seen from a corner, every face a labyrinth (the search for a way in), and on the near
// corner the keyhole, the one way in, in the signal red the site keeps for what breaks.

function Mark({ size, keyRef, keyFill = "var(--color-signal)", className = "" }: { size: number; keyRef?: React.Ref<SVGPathElement>; keyFill?: string; className?: string }) {
  const d = markDetail(size);
  const m = useMemo(() => markPaths(d), [d.rings, d.key]);
  const id = "mk" + useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs><mask id={id}><rect width="24" height="24" fill="#fff" /><path d={m.plate} fill="#000" /></mask></defs>
      <g mask={`url(#${id})`} fill="none" stroke="currentColor" strokeLinejoin="miter">
        <path d={m.inner} strokeWidth={d.wall} />
        <path d={m.frame} strokeWidth={d.edge} />
      </g>
      <path d={m.plate} fill="none" stroke="currentColor" strokeWidth={d.wall} />
      <path ref={keyRef} d={m.keyhole} fill={keyFill} />
    </svg>
  );
}

export function Emblem({ size = 22, className = "" }: { size?: number; className?: string }) {
  return <Mark size={size} className={className} />;
}

/**
 * The mark as page progress: the keyhole stays dim while you look around and turns signal red once every panel has
 * been visited (on the canvas) or the page has been read to the end. One colour write per frame, nothing else.
 */
export function ProgressEmblem({ size = 24 }: { size?: number }) {
  const key = useRef<SVGPathElement>(null);
  useEffect(() => {
    const el = key.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, worldP = -1;
    const off = onWorldMove((m) => { worldP = m.progress; on(); });
    const paint = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - innerHeight;
      const p = reduce ? 1 : worldP >= 0 ? worldP : Math.min(1, Math.max(0, max > 0 ? scrollY / max : 1));
      el.style.opacity = (0.35 + 0.65 * p).toFixed(3);
      el.style.fill = p > 0.995 ? "var(--color-signal)" : "var(--color-ink2)";
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(paint); };
    el.style.transition = "fill 700ms cubic-bezier(0.22,1,0.36,1), opacity 200ms linear";
    paint();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { off(); window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return <Mark size={size} keyRef={key} keyFill="var(--color-ink2)" />;
}
