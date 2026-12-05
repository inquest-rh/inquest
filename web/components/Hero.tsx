"use client";
import { useEffect, useRef, useState } from "react";
import { View, PerspectiveCamera } from "@react-three/drei";
import { gsap } from "gsap";
import { HERO, CTA, PROBLEM, AGENTS, FAQ } from "@/lib/content";
import { easeOut } from "@/lib/anim";
import { motion } from "@/lib/motion";
import { NeuralShell } from "./gl/NeuralShell";
import { heroLinks, STRANDS, type Strand, type Label } from "./gl/links";
import { trackView } from "./gl/Stage";
import { EditorCard, HoldToSeal, SealedBoxCard, useSealer } from "./HeroDemo";
import { scrollToHash } from "./SmoothScroll";
import { Magnetic } from "./motion/primitives";
import { SegTabs, useEngine, useManual, withTerms } from "./ui/Bits";
import { Marquee } from "./Marquee";

type Stats = { tasks: { open: number; paid: number }; verdicts: { signed: number } };
type Config = { feeBps: number | null; payout?: "escrow" | "manual" };

const slot = (i: number): Label => (heroLinks.labels[i] ??= {
  id: NODES[i].id, el: null, side: NODES[i].side, start: null, trunk: null, junction: null, halo: null, jtag: null, beads: [null, null],
  strands: Array.from({ length: STRANDS }, (): Strand => ({ path: null, node: null, knot: null, bead: null }))
});
// the part of the engine each section's cable runs through before it reaches the shell
const JUNCTION: Record<string, string> = {
  flow: "reward held in escrow",
  check: "every attack replayed twice",
  agents: "ai hunters plug in",
  pricing: "free to post",
  faq: "your code stays private"
};
const JUNCTION_MANUAL: Record<string, string> = { ...JUNCTION, flow: "payout · verdict → usdg", pricing: "bounty · on a true verdict" };

/** The five sections as nodes around the shell. Each one is a link and owns a cable to the rim. */
const NODES = [
  { id: "faq", n: "05", title: "Questions", side: -1 as const },
  { id: "pricing", n: "04", title: "Pricing", side: -1 as const },
  { id: "flow", n: "01", title: "How it works", side: 1 as const },
  { id: "check", n: "02", title: "The proof", side: 1 as const },
  { id: "agents", n: "03", title: "Agents", side: 1 as const }
];

function useFacts() {
  const stats = useEngine<Stats>("/api/stats");
  const signed = stats ? stats.verdicts.signed : null;
  const cfg = useEngine<Config>("/api/config");
  return {
    flow: stats ? `${stats.tasks.paid} paid · ${stats.tasks.open} open` : "post → attack → paid",
    check: stats ? `${stats.verdicts.signed} bug${stats.verdicts.signed === 1 ? "" : "s"} proven` : "replayed twice",
    agents: "one command",
    pricing: cfg?.payout === "manual" ? "bounty only, on a true verdict" : cfg?.feeBps != null ? `${(cfg.feeBps / 100).toFixed(1)}% fee · free to post` : "free to post",
    faq: "short answers + live payouts",
    signed
  } as unknown as Record<string, string> & { signed: number | null };
}

function Node({ node, i, fact }: { node: (typeof NODES)[number]; i: number; fact: string }) {
  const right = node.side > 0;
  return (
    <a href={`#${node.id}`} onClick={(e) => { e.preventDefault(); scrollToHash(`#${node.id}`); }}
      ref={(e) => { slot(i).el = e; }}
      className={`h-node group pointer-events-auto block w-[216px] py-1 ${right ? "text-right" : ""}`} aria-label={`${node.title}: ${fact}`}>
      <span className={`flex items-baseline gap-3 border-b border-white/15 pb-1.5 transition-colors duration-300 group-hover:border-white/60 ${right ? "flex-row-reverse" : ""}`}>
        <span className="mono text-[10px] text-ink3">{node.n}</span>
        <span className="mono text-[10.5px] uppercase tracking-[0.16em] text-ink2 transition-colors duration-300 group-hover:text-ink">{node.title}</span>
        <span aria-hidden="true" className={`mono ml-auto text-[10px] text-ink3 transition-transform duration-300 group-hover:text-ink ${right ? "ml-0 mr-auto group-hover:-translate-x-0.5" : "group-hover:translate-x-0.5"}`}>{right ? "←" : "→"}</span>
      </span>
      <span className="mono mt-1.5 block text-[10.5px] tabular-nums text-ink3">{fact}</span>
    </a>
  );
}

const TAGS = ["finding", "antenna", "verdict"] as const;
const tag = (i: number) => (heroLinks.tags[i] ??= { kind: TAGS[i], el: null, line: null });

/** Tags pinned to the shell by a leader line; the shell moves them every frame. */
function ShellTags({ signed }: { signed: number | null }) {
  const junction = useManual() ? JUNCTION_MANUAL : JUNCTION;
  const c = "mono pointer-events-none absolute left-0 top-0 whitespace-nowrap bg-[#07080a]/70 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.14em] will-change-transform";
  return (
    <div className="pointer-events-none absolute inset-0 z-[9] hidden lg:block" aria-hidden="true">
      <span ref={(e) => { tag(0).el = e; }} className={`${c} group/f`} style={{ opacity: 0 }} data-sealed="0">
        <span className="text-signal/90 group-data-[sealed=1]/f:hidden">bug found · money can be taken</span>
        <span className="hidden text-ink group-data-[sealed=1]/f:inline">encrypted · only the checker can read it</span>
      </span>
      {NODES.map((n, i) => (
        <span key={n.id} ref={(e) => { slot(i).jtag = e; }} className="mono pointer-events-none absolute left-0 top-0 whitespace-nowrap bg-[#07080a]/75 px-1 text-[9.5px] uppercase tracking-[0.16em] text-ink2 will-change-transform">{junction[n.id]}</span>
      ))}
      <span ref={(e) => { tag(1).el = e; }} className={`${c} text-ink2`} style={{ opacity: 0 }}>checker · replays every attack twice</span>
      <span ref={(e) => { tag(2).el = e; }} className={`${c} text-ink2`} style={{ opacity: 0 }}>proof · signed{signed != null ? ` · ${signed} so far` : ""}</span>
    </div>
  );
}

/** Technical marginalia; the clock counts from the last seal. */
function Marginalia() {
  const clock = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const t0 = performance.now();
    const id = window.setInterval(() => {
      const from = heroLinks.sealedAt > 0 ? heroLinks.sealedAt : t0;
      if (clock.current) clock.current.textContent = `t+${((performance.now() - from) / 1000).toFixed(1).padStart(4, "0")}s`;
    }, 100);
    return () => clearInterval(id);
  }, []);
  const m = "mono absolute hidden text-[10.5px] lowercase tracking-[0.04em] text-ink3 lg:block";
  return (
    <div aria-hidden="true">
      <span className={`${m} left-16 top-[100px]`}>live on robinhood chain</span>
      <span className={`${m} right-16 top-[100px]`}>your code stays encrypted</span>
      <span ref={clock} className="hidden" />
    </div>
  );
}

export function Hero() {
  const root = useRef<HTMLElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const sealer = useSealer();
  const facts = useFacts();
  const [small, setSmall] = useState(false);
  useEffect(() => { setSmall(window.matchMedia("(max-width: 1023px)").matches); }, []);
  const feedLayer = useRef<HTMLDivElement>(null);
  const srcRef = useRef(sealer.src); srcRef.current = sealer.src;
  // sealing starts: a few characters lift off the plain card and travel into the shell
  useEffect(() => {
    heroLinks.onFeed = () => {
      const layer = feedLayer.current, card = heroLinks.cards[0], hero = heroLinks.hero, c = heroLinks.center;
      if (!layer || !card || !hero || !c || motion.reduced) return;
      const r = (card.querySelector("textarea") ?? card).getBoundingClientRect(), hr = hero.getBoundingClientRect();
      if (!r.width) return;
      const text = srcRef.current.replace(/\s+/g, "");
      for (let i = 0; i < 9 && text; i++) {
        const el = document.createElement("span");
        el.textContent = text[Math.floor(Math.random() * text.length)];
        const x = r.left - hr.left + 12 + Math.random() * (r.width - 24), y = r.top - hr.top + 8 + Math.random() * (r.height - 16);
        el.className = "mono absolute text-[12px] text-ink";
        el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.opacity = "0";
        layer.appendChild(el);
        el.animate([
          { transform: "translate3d(0,0,0)", opacity: 0 },
          { transform: "translate3d(0,-6px,0)", opacity: 0.9, offset: 0.2 },
          { transform: `translate3d(${c.x - x}px, ${c.y - y}px, 0) scale(0.4)`, opacity: 0 }
        ], { duration: 820, delay: i * 50, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "both" }).onfinish = () => el.remove();
      }
    };
    return () => { heroLinks.onFeed = null; };
  }, []);
  const doSeal = () => { sealer.run(true).then(() => { heroLinks.sealedAt = performance.now(); }); };
  const tapOpen = () => { motion.hold = true; setTimeout(() => { motion.hold = false; doSeal(); }, 700); };
  const [side, setSide] = useState<"open" | "sealed">("sealed");

  useEffect(() => {
    heroLinks.hero = root.current;
    heroLinks.view = view.current;
    const untrack = trackView(view.current);
    return () => { untrack(); heroLinks.hero = null; heroLinks.view = null; };
  }, []);

  // intro; on the scrolling page (phones, tablets) the hero also fades as it leaves
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.timeline({ defaults: { ease: easeOut, duration: 0.6 } })
        .from(".h-line > span", { yPercent: 112, stagger: 0.08 }, 0.15)
        .from(".h-sub", { opacity: 0, y: 12 }, 0.45)
        .from(".h-cta > *", { opacity: 0, y: 12, stagger: 0.06 }, 0.55)
        .from(".h-node", { opacity: 0, stagger: 0.06, duration: 0.45 }, 0.7)
        .from(".h-card", { opacity: 0, y: 12, stagger: 0.08 }, 0.6);
      if (!motion.canvas) {
        gsap.timeline({ scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: 0.6, onUpdate: (st) => { motion.heroExit = st.progress; } } })
          .to(".h-copy", { y: -90, opacity: 0, ease: "none" }, 0);
      }
    }, root);
    return () => ctx.revert();
  }, []);

  const toNdc = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    motion.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    motion.pointer.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    motion.pointer.inside = true;
  };

  return (
    <section id="top" data-hero ref={root} tabIndex={-1} className="relative flex w-full flex-col overflow-clip outline-none lg:block lg:h-[max(100svh,780px)]" aria-label="Introduction">
      <div className="hub-bg absolute inset-0 bg-[#07080a]" />
      <div className="hero-spot pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="tech-grid" aria-hidden="true" />
      <Marginalia />

      {/* the shell's view: the centre-right of the hub on desktop, a band under the copy on phones */}
      <div ref={view}
        className="relative order-2 h-[46svh] w-full lg:absolute lg:bottom-[40px] lg:left-[27%] lg:right-[17%] lg:top-[110px] lg:h-auto lg:w-auto"
        onPointerMove={toNdc}
        onPointerLeave={() => { motion.pointer.inside = false; }}
        onPointerDown={(e) => { if (e.pointerType !== "mouse") tapOpen(); }}
        aria-label="A torus drawn as a lattice of points with bundles of fine spikes; one bundle is red, the finding. Hold the seal button to pull the spikes in."
        role="img">
        <View className="absolute inset-0">
          <PerspectiveCamera makeDefault fov={30} position={[0, 0, 11]} />
          <NeuralShell small={small} />
        </View>
      </div>

      <div ref={feedLayer} className="pointer-events-none absolute inset-0 z-[10] hidden lg:block" aria-hidden="true" />

      {/* cables: section label → rim, and the data line plain card → shell → sealed card */}
      <svg className="pointer-events-none absolute inset-0 z-[8] hidden h-full w-full lg:block" aria-hidden="true">
        {NODES.map((n, i) => (
          <g key={n.id}>
            <path ref={(e) => { slot(i).trunk = e; }} fill="none" stroke="rgba(244,246,249,0.34)" strokeWidth="1" />
            {[0, 1].map((q) => <circle key={`tb${q}`} ref={(e) => { slot(i).beads[q] = e; }} r="2" fill="#f4f6f9" style={{ opacity: 0 }} />)}
            {Array.from({ length: STRANDS }, (_, j) => (
              <g key={j}>
                <path ref={(e) => { slot(i).strands[j].path = e; }} fill="none" stroke={`rgba(244,246,249,${(0.26 - j * 0.028).toFixed(3)})`} strokeWidth={j === 0 ? 0.9 : 0.6} />
                <circle ref={(e) => { slot(i).strands[j].knot = e; }} r="1.3" fill="#c9ced8" cx="-10" cy="-10" />
                <circle ref={(e) => { slot(i).strands[j].bead = e; }} r="1.5" fill="#f4f6f9" style={{ opacity: 0 }} />
                <circle ref={(e) => { slot(i).strands[j].node = e; }} r={j === 0 ? 2.2 : 1.6} fill="#07080a" stroke="#f4f6f9" strokeWidth="0.9" cx="-10" cy="-10" />
              </g>
            ))}
            <circle ref={(e) => { slot(i).halo = e; }} r="9" fill="none" stroke="#f4f6f9" strokeWidth="0.75" cx="-20" cy="-20" />
            <circle ref={(e) => { slot(i).junction = e; }} r="3.2" fill="#07080a" stroke="#f4f6f9" strokeWidth="1.1" cx="-20" cy="-20" />
            <circle ref={(e) => { slot(i).start = e; }} r="2.6" fill="#07080a" stroke="#f4f6f9" strokeWidth="1" cx="-10" cy="-10" />
          </g>
        ))}
        {TAGS.map((t, i) => <path key={t} ref={(e) => { tag(i).line = e; }} fill="none" stroke="#f4f6f9" strokeWidth="0.75" />)}
        <path ref={(e) => { heroLinks.path = e; }} fill="none" stroke="rgba(244,246,249,0.28)" strokeWidth="1" style={{ opacity: 0 }} />
        <circle ref={(e) => { heroLinks.dot = e; }} r="2.5" fill="#f4f6f9" style={{ opacity: 0 }} />
      </svg>

      <ShellTags signed={facts.signed} />

      {/* section nodes: two left (under the copy), three right */}
      <div className="pointer-events-none absolute inset-0 z-[12] hidden lg:block">
        <div className="absolute left-16 top-[60%] space-y-7">{NODES.filter((n) => n.side < 0).map((n) => <Node key={n.id} node={n} i={NODES.indexOf(n)} fact={facts[n.id]} />)}</div>
        <div className="absolute right-12 top-[21%] space-y-7">{NODES.filter((n) => n.side > 0).map((n) => <Node key={n.id} node={n} i={NODES.indexOf(n)} fact={facts[n.id]} />)}</div>
      </div>

      {/* the live engine: the editor and the box hang from the shell (desktop) */}
      <div className="pointer-events-none absolute inset-0 z-[11] hidden lg:block">
        <div ref={(e) => { heroLinks.cards[0] = e; }} className="h-card absolute bottom-12 left-[max(22%,300px)] w-[252px]">
          <EditorCard src={sealer.src} setSrc={sealer.setSrc} rows={8} sealedK={sealer.res?.fresh ? sealer.res.k : 0} movable />
          <HoldToSeal onSeal={doSeal} disabled={!sealer.to} className="pointer-events-auto mt-4" />
        </div>
        <div ref={(e) => { heroLinks.cards[1] = e; }} className="h-card absolute bottom-12 right-12 w-[250px]">
          <SealedBoxCard res={sealer.res} err={sealer.err} />
        </div>
      </div>

      {/* copy */}
      <div className="h-copy pointer-events-none relative z-10 order-1 px-6 pb-6 pt-[112px] lg:absolute lg:left-16 lg:top-[116px] lg:w-[min(36%,500px)] lg:p-0">
        <h1 className="display pointer-events-auto text-[clamp(26px,2.7vw,42px)] leading-[1.06] tracking-[-0.02em] text-ink">
          <span className="h-line block overflow-hidden pb-[0.06em]"><span className="h-light block font-normal text-ink/80">{HERO.lines[0]}</span></span>
          <span className="h-line block overflow-hidden pb-[0.06em]"><span className="block text-ink [text-shadow:0_0_0.6px_#f4f6f9,0_0_0.6px_#f4f6f9]">{HERO.lines[1]}</span></span>
          <span className="h-line block overflow-hidden pb-[0.06em]"><span className="h-light block text-ink/80">{HERO.lines[2]}</span></span>
        </h1>
        <div className="pointer-events-auto">
          <p className="h-sub mt-5 max-w-[400px] text-[13.5px] leading-[1.7] text-ink2">{withTerms(HERO.sub)}</p>
          <div className="h-cta mt-6 flex flex-wrap items-center gap-3">
            <Magnetic><a href={CTA.href} className="btn btn-white">{CTA.label}</a></Magnetic>
            <a href={HERO.secondary.href} onClick={(e) => { e.preventDefault(); scrollToHash(HERO.secondary.href); }} className="btn btn-ghost">{HERO.secondary.label}</a>
          </div>
          <div className="h-cta mt-5 max-w-[440px] lg:hidden">
            <SegTabs label="Bounty kind" value={side} onChange={setSide} items={[{ id: "open", label: PROBLEM.open.name }, { id: "sealed", label: PROBLEM.sealed.name }]} className="w-[280px]" />
            <div className="mt-3 grid" aria-live="polite">
              {(["open", "sealed"] as const).map((k) => (
                <p key={k} aria-hidden={side !== k} className="text-[13px] leading-[1.6] text-ink2 transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] [grid-area:1/1]"
                  style={{ opacity: side === k ? 1 : 0, transform: side === k ? "none" : "translate3d(0,4px,0)" }}>
                  {k === "open" ? PROBLEM.openLine : withTerms(PROBLEM.sealedLine)}
                  <span className="mono mt-1 block text-[10.5px] lowercase text-ink3">{(k === "open" ? PROBLEM.open : PROBLEM.sealed).rows.join(" · ")}</span>
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* phones and tablets: the same engine, stacked; the sections as a list */}
      <div className="relative z-10 order-3 space-y-5 px-6 pb-8 lg:hidden">
        <EditorCard src={sealer.src} setSrc={sealer.setSrc} rows={9} sealedK={sealer.res?.fresh ? sealer.res.k : 0} />
        <div className="flex justify-center"><HoldToSeal onSeal={doSeal} disabled={!sealer.to} /></div>
        <SealedBoxCard res={sealer.res} err={sealer.err} />
        <nav aria-label="Sections" className="grid gap-4 pt-2 sm:grid-cols-2">
          {[...NODES].sort((a, b) => a.n.localeCompare(b.n)).map((n) => (
            <a key={n.id} href={`#${n.id}`} onClick={(e) => { e.preventDefault(); scrollToHash(`#${n.id}`); }} className="block border-b border-white/15 pb-2">
              <span className="mono text-[10px] text-ink3">{n.n}</span> <span className="mono text-[10.5px] uppercase tracking-[0.16em] text-ink2">{n.title}</span>
              <span className="mono mt-1 block text-[10.5px] text-ink3">{facts[n.id]}</span>
            </a>
          ))}
        </nav>
      </div>
      <div className="relative z-10 order-4 lg:hidden"><Marquee /></div>
    </section>
  );
}
