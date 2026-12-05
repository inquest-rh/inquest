"use client";
// Desktop: the page is a canvas. The hub (hero) sits in the middle, the sections are panels around it, and cables
// run from the hub's section labels out to each panel. You move by dragging anywhere that is not a control, with
// the wheel or trackpad in both axes, with the arrow keys, or by flying to a panel from a label, the nav or the map.
// Only the world's transform changes while moving. Phones and tablets keep the normal scrolling page.
import { useEffect, useRef, useState } from "react";
import { motion, damp, clamp01 } from "@/lib/motion";

const INTERACTIVE = "a,button,input,textarea,select,label,summary,[role=tab],[role=button],[role=slider],[contenteditable=true],.no-pan";
const NAV_H = 96;

type Rect = { id: string; x: number; y: number; w: number; h: number };
type Move = { x: number; y: number; vw: number; vh: number; W: number; H: number; away: number; progress: number };

const S = {
  vp: null as HTMLElement | null, el: null as HTMLElement | null,
  x: 0, y: 0, tx: 0, ty: 0, lambda: 12, raf: 0, last: 0,
  fly: null as null | { fx: number; fy: number; x: number; y: number; t0: number; ms: number; depth: number },
  zoom: 1,
  hub: { x: 0, y: 0, w: 0, h: 0 }, W: 0, H: 0, visited: new Set<string>(), panels: [] as Rect[]
};
const subs = new Set<(m: Move) => void>();
export const onWorldMove = (fn: (m: Move) => void) => { subs.add(fn); return () => { subs.delete(fn); }; };

const clampX = (v: number) => Math.min(Math.max(v, 0), Math.max(0, S.W - innerWidth));
const clampY = (v: number) => Math.min(Math.max(v, 0), Math.max(0, S.H - innerHeight));
// smootherstep: speed and acceleration both start and end at zero, so a flight eases in and settles without a jolt
// (peak speed 1.9x the average; the old quartic curve peaked at 4x and dragged the whole page past in a blur)
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function paint() {
  if (!S.el) return;
  S.el.style.transform = `translate3d(${(-S.x).toFixed(2)}px, ${(-S.y).toFixed(2)}px, 0)`;
  // a long flight pulls the camera back a little and brings it in again on arrival, so the eye keeps its bearings
  if (S.vp) S.vp.style.transform = S.zoom < 0.9995 ? `scale(${S.zoom.toFixed(4)})` : "";
  const vw = innerWidth, vh = innerHeight;
  // how far the view has left the hub: 0 on it, 1 a screen away. The shell seals as you leave.
  const dx = Math.max(0, Math.abs(S.x + vw / 2 - (S.hub.x + S.hub.w / 2)) - S.hub.w / 2 + vw / 2);
  const dy = Math.max(0, Math.abs(S.y + vh / 2 - (S.hub.y + S.hub.h / 2)) - S.hub.h / 2 + vh / 2);
  const away = clamp01(Math.hypot(dx, dy) / (vh * 0.9));
  motion.heroExit = away;
  S.panels.forEach((p) => { if (p.x < S.x + vw * 0.7 && p.x + p.w > S.x + vw * 0.3 && p.y < S.y + vh * 0.7 && p.y + p.h > S.y + vh * 0.3) S.visited.add(p.id); });
  const m = { x: S.x, y: S.y, vw, vh, W: S.W, H: S.H, away, progress: S.panels.length ? S.visited.size / S.panels.length : 0 };
  subs.forEach((f) => f(m));
}

function loop(now: number) {
  S.raf = 0;
  const dt = Math.min(0.05, (now - (S.last || now)) / 1000); S.last = now;
  if (S.fly) {
    const t = Math.min(1, (now - S.fly.t0) / S.fly.ms), e = smoother(t);
    S.x = S.fly.fx + (S.fly.x - S.fly.fx) * e; S.y = S.fly.fy + (S.fly.y - S.fly.fy) * e;
    S.tx = S.x; S.ty = S.y;
    S.zoom = 1 - S.fly.depth * Math.pow(Math.sin(Math.PI * t), 2);
    if (t >= 1) { S.fly = null; S.zoom = 1; }
  } else {
    S.x = damp(S.x, S.tx, S.lambda, dt); S.y = damp(S.y, S.ty, S.lambda, dt);
    if (Math.abs(S.x - S.tx) < 0.05 && Math.abs(S.y - S.ty) < 0.05) { S.x = S.tx; S.y = S.ty; }
  }
  paint();
  if (S.fly || S.x !== S.tx || S.y !== S.ty) S.raf = requestAnimationFrame(loop); else S.last = 0;
}
const kick = () => { if (!S.raf) S.raf = requestAnimationFrame(loop); };
const nudge = (dx: number, dy: number, lambda = 12) => { if (S.fly) { S.fly = null; S.zoom = 1; } S.lambda = lambda; S.tx = clampX(S.tx + dx); S.ty = clampY(S.ty + dy); kick(); };

function goTo(x: number, y: number) {
  x = clampX(x); y = clampY(y);
  if (motion.reduced) { S.fly = null; S.x = S.tx = x; S.y = S.ty = y; paint(); return; }
  const d = Math.hypot(x - S.x, y - S.y);
  if (d < 1) return;
  S.fly = { fx: S.x, fy: S.y, x, y, t0: performance.now(), ms: Math.min(1350, 720 + d * 0.16), depth: Math.min(0.075, d / 40000) };
  kick();
}

/** Worldspace box of an element (the world is translated by -x, -y). */
const box = (el: Element) => {
  const r = el.getBoundingClientRect(), z = S.zoom, cx = innerWidth / 2, cy = innerHeight / 2;
  // undo the flight's pull-back, which scales the viewport around its centre
  return { x: cx + (r.left - cx) / z + S.x, y: cy + (r.top - cy) / z + S.y, w: r.width / z, h: r.height / z };
};

/** Flies to a section, a block inside one, or the hub. Panels taller than the screen land with their top under the nav. */
export function flyTo(target: string | Element) {
  if (typeof target === "string") {
    if (!target || target === "#top" || target === "#hub") return goTo(S.hub.x + (S.hub.w - innerWidth) / 2, S.hub.y + (S.hub.h - innerHeight) / 2);
    const el = document.querySelector(target);
    if (!el) return;
    target = el;
  }
  const b = box(target), vw = innerWidth, vh = innerHeight;
  const x = b.w <= vw - 96 ? b.x + b.w / 2 - vw / 2 : b.x - 48;
  const y = b.h <= vh - NAV_H - 40 ? b.y + b.h / 2 - (vh + NAV_H) / 2 + NAV_H : b.y - NAV_H - 16;
  goTo(x, y);
}

/** Cables in world space: from each hub label out to its panel, with a bead riding each one. */
function useCables(world: React.RefObject<HTMLElement | null>) {
  const [cables, setCables] = useState<{ id: string; d: string; end: [number, number] }[]>([]);
  const [rects, setRects] = useState<{ hub: Rect | null; panels: Rect[] }>({ hub: null, panels: [] });
  useEffect(() => {
    const w = world.current;
    if (!w || !document.documentElement.classList.contains("canvas")) return;
    const measure = () => {
      const hubEl = w.querySelector<HTMLElement>("[data-cell=hub]");
      if (!hubEl) return;
      S.hub = box(hubEl);
      S.W = w.scrollWidth; S.H = w.scrollHeight;
      const panels = Array.from(w.querySelectorAll<HTMLElement>("[data-panel]")).map((el) => ({ id: el.dataset.panel!, ...box(el) }));
      S.panels = panels.filter((p) => p.id !== "close");
      const out: { id: string; d: string; end: [number, number] }[] = [];
      w.querySelectorAll<HTMLElement>(".h-node").forEach((lab) => {
        const id = lab.getAttribute("href")!.slice(1), p = panels.find((q) => q.id === id);
        if (!p) return;
        const l = box(lab), left = p.x + p.w / 2 < S.hub.x + S.hub.w / 2;
        const x0 = left ? l.x - 6 : l.x + l.w + 6, y0 = l.y + 13;
        const x1 = left ? p.x + p.w : p.x, y1 = p.y + Math.min(150, p.h / 2);
        const k = Math.abs(x1 - x0) * 0.5;
        out.push({ id, d: `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${(x0 + (left ? -k : k)).toFixed(1)} ${y0.toFixed(1)}, ${(x1 + (left ? k : -k)).toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`, end: [x1, y1] });
      });
      setCables(out);
      setRects({ hub: { id: "hub", ...S.hub }, panels });
      S.tx = clampX(S.tx); S.ty = clampY(S.ty); S.x = clampX(S.x); S.y = clampY(S.y); paint();
    };
    const ro = new ResizeObserver(() => requestAnimationFrame(measure));
    ro.observe(w);
    w.querySelectorAll("[data-panel], [data-cell]").forEach((el) => ro.observe(el));
    document.fonts?.ready.then(measure);
    measure();
    return () => ro.disconnect();
  }, [world]);
  return { cables, rects };
}

function MiniMap({ rects }: { rects: { hub: Rect | null; panels: Rect[] } }) {
  const vpRef = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const MW = 176;
  useEffect(() => { if (S.W) setScale(MW / S.W); }, [rects]);
  useEffect(() => onWorldMove((m) => {
    const v = vpRef.current;
    // on the hub the section labels already navigate; the map shows once you leave it
    if (wrap.current) { const show = m.away > 0.15; wrap.current.style.opacity = show ? "1" : "0"; wrap.current.style.pointerEvents = show ? "auto" : "none"; }
    if (!v || !m.W) return;
    const k = MW / m.W;
    v.style.transform = `translate3d(${(m.x * k).toFixed(1)}px, ${(m.y * k).toFixed(1)}px, 0)`;
    v.style.width = `${m.vw * k}px`; v.style.height = `${m.vh * k}px`;
  }), []);
  if (!scale || !rects.hub) return null;
  const all = [rects.hub, ...rects.panels];
  const go = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const wx = (e.clientX - r.left) / scale, wy = (e.clientY - r.top) / scale;
    const hit = all.find((p) => wx >= p.x && wx <= p.x + p.w && wy >= p.y && wy <= p.y + p.h);
    if (hit) flyTo(hit.id === "hub" ? "#top" : `[data-panel=${hit.id}]`);
    else goTo(wx - innerWidth / 2, wy - innerHeight / 2);
  };
  return (
    <div ref={wrap} className="fixed bottom-6 right-6 z-40 hidden select-none opacity-0 transition-opacity duration-500 lg:block" aria-hidden="true">
      <p className="mono mb-2 text-right text-[10px] lowercase tracking-[0.04em] text-ink3">drag, or use ← ↑ → ↓ to move</p>
      <div onClick={go} className="reg relative cursor-pointer border border-white/10 bg-[#07080a]/80 backdrop-blur-md" style={{ width: MW, height: S.H * scale }}>
        {all.map((p) => (
          <div key={p.id} className={`absolute border ${p.id === "hub" ? "border-white/40 bg-white/[0.06]" : "border-white/20"}`}
            style={{ left: p.x * scale, top: p.y * scale, width: p.w * scale, height: p.h * scale }} title={p.id} />
        ))}
        <div ref={vpRef} className="pointer-events-none absolute left-0 top-0 border border-white/80" />
      </div>
    </div>
  );
}

/** On the hub: the page moves sideways too, so say so, and give each side a button. Fades out once you leave the hub. */
function MoveHint() {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => onWorldMove((m) => {
    if (!wrap.current) return;
    const show = m.away < 0.12;
    wrap.current.style.opacity = show ? "1" : "0";
    wrap.current.style.pointerEvents = show ? "auto" : "none";
    wrap.current.style.transform = `translate(-50%, ${show ? 0 : 8}px)`;
  }), []);
  const side = "group flex items-center gap-2 rounded-[2px] border border-white/20 bg-[#07080a]/85 px-3 py-2 text-[11px] text-ink2 backdrop-blur-md transition-colors hover:border-white/60 hover:text-ink";
  return (
    <div ref={wrap} className="mono fixed bottom-3 left-1/2 z-40 hidden -translate-x-1/2 items-center gap-3 transition-[opacity,transform] duration-500 lg:flex" style={{ opacity: 0 }}>
      <button type="button" onClick={() => flyTo("[data-panel=pricing]")} className={side}><span className="hint-l inline-block">←</span>Pricing · Questions</button>
      <span className="whitespace-nowrap px-2 text-[10.5px] uppercase tracking-[0.14em] text-ink3">drag · swipe · arrow keys</span>
      <button type="button" onClick={() => flyTo("[data-panel=flow]")} className={side}>How it works · Proof<span className="hint-r inline-block">→</span></button>
    </div>
  );
}

export function World({ children }: { children: React.ReactNode }) {
  const vp = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(document.documentElement.classList.contains("canvas")); }, []);
  const { cables, rects } = useCables(world);

  useEffect(() => {
    if (!on) return;
    motion.canvas = true;
    S.vp = vp.current; S.el = world.current;
    const v = vp.current!;
    // start on the hub
    requestAnimationFrame(() => {
      const hub = world.current?.querySelector("[data-cell=hub]");
      if (hub) { S.hub = box(hub); S.W = world.current!.scrollWidth; S.H = world.current!.scrollHeight; }
      S.x = S.tx = clampX(S.hub.x + (S.hub.w - innerWidth) / 2); S.y = S.ty = clampY(S.hub.y + (S.hub.h - innerHeight) / 2);
      paint();
      if (location.hash) setTimeout(() => flyTo(location.hash), 200);
    });

    // drag to pan, with a glide after release
    let drag: null | { sx: number; sy: number; ox: number; oy: number; on: boolean; vx: number; vy: number; lt: number; lx: number; ly: number; id: number } = null;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === "touch" || (e.target as Element).closest(INTERACTIVE)) return;
      drag = { sx: e.clientX, sy: e.clientY, ox: S.x, oy: S.y, on: false, vx: 0, vy: 0, lt: e.timeStamp, lx: e.clientX, ly: e.clientY, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.on) {
        if (Math.hypot(dx, dy) < 5) return;
        drag.on = true; v.classList.add("panning"); v.setPointerCapture(e.pointerId); getSelection()?.removeAllRanges();
      }
      const dt = Math.max(1, e.timeStamp - drag.lt);
      drag.vx = drag.vx * 0.6 + ((e.clientX - drag.lx) / dt) * 0.4; drag.vy = drag.vy * 0.6 + ((e.clientY - drag.ly) / dt) * 0.4;
      drag.lt = e.timeStamp; drag.lx = e.clientX; drag.ly = e.clientY;
      S.fly = null; S.zoom = 1;
      S.tx = clampX(drag.ox - dx); S.ty = clampY(drag.oy - dy); S.x = S.tx; S.y = S.ty;
      paint();
    };
    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.on) {
        v.classList.remove("panning");
        const fresh = e.timeStamp - drag.lt < 80;
        if (fresh && !motion.reduced) nudge(-drag.vx * 260, -drag.vy * 260, 4.5);
        // a drag is not a click
        const stop = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
      }
      drag = null;
    };
    // wheel and trackpad: both axes; things that scroll themselves keep their wheel
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) { e.preventDefault(); return; }
      let dx = e.deltaX, dy = e.deltaY;
      if (e.deltaMode === 1) { dx *= 16; dy *= 16; }
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      for (let n = e.target as HTMLElement | null; n && n !== v; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (dy && /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1 && ((dy < 0 && n.scrollTop > 0) || (dy > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1))) return;
        if (dx && /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1 && ((dx < 0 && n.scrollLeft > 0) || (dx > 0 && n.scrollLeft + n.clientWidth < n.scrollWidth - 1))) return;
      }
      e.preventDefault();
      nudge(dx, dy, 14);
    };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], [role=tablist], [role=slider]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const step = 140, page = innerHeight * 0.85;
      const k: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step], PageDown: [0, page], PageUp: [0, -page], " ": [0, e.shiftKey ? -page : page] };
      if (e.key === "Home") { e.preventDefault(); flyTo("#top"); return; }
      if (k[e.key]) { e.preventDefault(); nudge(k[e.key][0], k[e.key][1], 9); }
    };
    // the browser scrolls the clipped viewport to show a focused element; undo that and fly there instead
    const scrolled = () => { if (v.scrollLeft || v.scrollTop) { v.scrollLeft = 0; v.scrollTop = 0; } };
    const focus = (e: FocusEvent) => {
      const t = e.target as HTMLElement, r = t.getBoundingClientRect();
      if (r.bottom < NAV_H || r.top > innerHeight || r.right < 0 || r.left > innerWidth) flyTo(t);
    };
    const resize = () => { S.tx = clampX(S.tx); S.ty = clampY(S.ty); kick(); };
    v.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    v.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    v.addEventListener("scroll", scrolled);
    v.addEventListener("focusin", focus);
    window.addEventListener("resize", resize);
    return () => {
      v.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up); v.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key);
      v.removeEventListener("scroll", scrolled); v.removeEventListener("focusin", focus); window.removeEventListener("resize", resize);
      cancelAnimationFrame(S.raf); S.raf = 0; motion.canvas = false;
    };
  }, [on]);

  return (
    <>
      <div ref={vp} className="world-vp">
        <main ref={world} className="world">
          <svg className="world-cables" width={S.W || 1} height={S.H || 1} aria-hidden="true">
            {cables.map((c, i) => (
              <g key={c.id}>
                <path id={`cable-${c.id}`} d={c.d} fill="none" stroke="rgba(244,246,249,0.18)" strokeWidth="1" />
                <circle cx={c.end[0]} cy={c.end[1]} r="3" fill="#07080a" stroke="rgba(244,246,249,0.7)" strokeWidth="1" />
                {!motion.reduced && (
                  <circle r="2" fill="#f4f6f9">
                    <animateMotion dur={`${7 + i}s`} begin={`${-i * 1.7}s`} repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keySplines="0.45 0 0.55 1"><mpath href={`#cable-${c.id}`} /></animateMotion>
                  </circle>
                )}
              </g>
            ))}
          </svg>
          {children}
        </main>
      </div>
      {on && <MiniMap rects={rects} />}
      {on && <MoveHint />}
    </>
  );
}
