"use client";
import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { ESCROW_LEDE, FLOW as FLOW_ESCROW, FLOW_INTRO, FLOW_MANUAL, LEDE_MANUAL, SEES_BY_STEP as SEES_ESCROW, SEES_MANUAL, ZONES } from "@/lib/content";
import { RUN } from "@/lib/run";
import { scrollToHash } from "./SmoothScroll";
import { Editorial, SectionHead, linkHashes, useManual, withTerms } from "./ui/Bits";

// The escrow track. x positions in a 960-wide viewBox; `at` is the scroll progress where the line reaches it.
const W = 960, Y = 62;
const NODES = [
  { x: 40, y: Y, name: "Posted", note: "free", at: 0 },
  { x: 250, y: Y, name: "Locked", note: "reward held safe", at: 0.45 },
  { x: 460, y: Y, name: "Checked", note: "replayed twice", at: 0.7 },
  { x: 700, y: 22, name: "Paid to the hunter", note: "bug proven", at: 0.95 },
  { x: 700, y: 104, name: "Back to you", note: "no bug found", at: 2 } // the alternative: stays dashed
];
// manual payouts: same track, no lock and no refund; the first proven exploit is paid by hand in USDG
const LABELS_MANUAL: [string, string][] = [["Posted", "no money yet"], ["Approved", "hunters join · clock starts"], ["Checked", "2 runs must agree"], ["Paid to the winner", "USDG · first proven exploit"], ["Deadline", "nothing proven · nothing paid"]];
const nodesFor = (manual: boolean) => manual ? NODES.map((n, i) => ({ ...n, name: LABELS_MANUAL[i][0], note: LABELS_MANUAL[i][1] })) : NODES;
const [A, , C, PAID, BACK] = NODES;
const curve = (to: { x: number; y: number }) => `M${C.x} ${C.y} C ${C.x + 120} ${C.y}, ${to.x - 130} ${to.y}, ${to.x} ${to.y}`;

function Track({ p, manual = false }: { p: number; manual?: boolean }) {
  const NODES = nodesFor(manual);
  const current = NODES.reduce((k, n, i) => (p >= n.at - 0.001 ? i : k), 0);
  const fill = Math.min(1, p / 0.95) * (PAID.x - A.x) + A.x;
  return (
    <svg viewBox={`0 0 ${W} 132`} className="w-full" role="img" aria-label={manual ? "Posted, approved, checked, then paid to the first hunter whose exploit is proven, or nothing paid at the deadline" : "Posted, locked, checked, then paid to the worker on a true verdict, or back to you after the deadline"}>
      <defs><clipPath id="flow-clip"><rect x="0" y="0" width={fill} height="140" /></clipPath></defs>
      <g stroke="rgba(255,255,255,0.14)" fill="none">
        <path d={`M${A.x} ${Y} H${C.x}`} /><path d={curve(PAID)} /><path d={curve(BACK)} strokeDasharray="4 6" />
      </g>
      <g clipPath="url(#flow-clip)" fill="none" stroke="#f4f6f9" strokeWidth="1.4"><path d={`M${A.x} ${Y} H${C.x}`} /><path d={curve(PAID)} /></g>
      {NODES.map((n, i) => {
        const on = i === current, done = p >= n.at - 0.001;
        const side = i >= 3;
        return (
          <g key={n.name}>
            <rect x={n.x - 6} y={n.y - 6} width="12" height="12" transform={`rotate(45 ${n.x} ${n.y})`}
              fill={done ? (i === 3 ? "#4cc38a" : "#f4f6f9") : "#0a0b0d"} stroke={i === 4 ? "rgba(244,246,249,0.55)" : "rgba(244,246,249,0.6)"} strokeDasharray={i === 4 ? "2 2" : undefined}
              style={{ filter: on ? "drop-shadow(0 0 6px rgba(244,246,249,0.75))" : "none", transition: "fill .35s, filter .35s" }} />
            <text x={side ? n.x + 18 : n.x} y={side ? n.y + 4 : n.y + 28} textAnchor={side ? "start" : "middle"} fontSize="13" fontFamily="var(--font-grotesk)" fill={done || i === 4 ? "#f4f6f9" : "#9a9ca3"}>{n.name}</text>
            <text x={side ? n.x + 18 : n.x} y={side ? n.y + 20 : n.y + 44} textAnchor={side ? "start" : "middle"} fontSize="10.5" fontFamily="var(--font-jetbrains)" fill="#9a9ca3">{n.note}</text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * One real task and where its money can go, in one pinned screen (about 1.4 viewports of scroll on desktop):
 * the escrow track fills on top, the five steps sit bottom left, the event log they left bottom right.
 * Phones and reduced motion get no pin: steps become a swipe row (phones) or a clickable list.
 */
export function FlowSection() {
  const manual = useManual();
  const FLOW = manual ? FLOW_MANUAL : FLOW_ESCROW;
  const lede = manual ? LEDE_MANUAL : ESCROW_LEDE;
  const root = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const swipe = useRef<HTMLOListElement>(null);
  const [step, setStep] = useState(0);
  const [p, setP] = useState(0);
  const jump = useRef<(i: number) => void>((i) => { setStep(i); setP(NODE_AT[i]); });

  useEffect(() => {
    const mm = gsap.matchMedia();
    mm.add("(min-width: 900px) and (prefers-reduced-motion: no-preference)", () => {
      if (document.documentElement.classList.contains("canvas")) return; // on the canvas the steps are clicked, not scrolled
      const fits = () => (root.current?.offsetHeight ?? 0) <= innerHeight - 72;
      const tl = gsap.timeline({ scrollTrigger: { trigger: root.current, start: () => (fits() ? "bottom bottom" : "top top+=72"), end: "+=40%", pin: true, scrub: 0.3, invalidateOnRefresh: true,
        onUpdate: (s) => {
          setP(s.progress);
          setStep(Math.min(FLOW.length - 1, Math.floor(s.progress * FLOW.length * 0.999)));
          if (bar.current) bar.current.style.transform = `scaleY(${s.progress})`;
        } } });
      tl.to({}, { duration: 1 });
      jump.current = (i) => { const t = tl.scrollTrigger!; scrollToHash("", t.start + ((i + 0.5) / FLOW.length) * (t.end - t.start)); };
      return () => { jump.current = (i) => { setStep(i); setP(NODE_AT[i]); }; };
    });
    // phones: the swipe row drives the step
    const row = swipe.current;
    let io: IntersectionObserver | null = null;
    if (row) {
      io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { const i = Number((e.target as HTMLElement).dataset.i); setStep(i); setP(NODE_AT[i]); } }), { root: row, threshold: 0.6 });
      row.querySelectorAll("[data-i]").forEach((el) => io!.observe(el));
    }
    return () => { mm.revert(); io?.disconnect(); };
  }, []);

  const f = FLOW[step];
  return (
    <section id="flow" ref={root} className="sec relative bg-void" aria-label="One real task">
      <div className="mx-auto w-full max-w-[1200px]">
        <div className="lg:hidden"><SectionHead n="01" title={FLOW_INTRO.title} lede={withTerms(lede)} /></div>
        <div className="mt-6 hidden rounded-[2px] border border-white/10 px-6 py-3 md:block lg:mt-0"><Track p={p} manual={!!manual} /></div>
        <p className="mono mt-5 text-[11.5px] leading-[1.7] text-ink2 md:hidden">{manual ? <>Posted → Approved → Checked → Paid to the first proven hunter <span className="text-ink3">· or the deadline: nothing paid</span></> : <>Posted → Locked → Checked → Paid to the hunter <span className="text-ink3">· or no bug: back to you</span></>}</p>
      </div>
      <Editorial n="01" title={FLOW_INTRO.title} lede={withTerms(lede)} stacked={false} className="mt-5">

        <div className="grid grid-cols-1 gap-5 min-[900px]:grid-cols-[1fr_1.1fr]">
          <div>
            <p className="max-w-[460px] text-[13px] leading-[1.6] text-ink3">{FLOW_INTRO.body}</p>
            {/* desktop: compact list, the active step opens */}
            <ol className="relative mt-4 hidden pl-6 min-[900px]:block">
              <div className="absolute bottom-2 left-0 top-2 w-px bg-white/15" aria-hidden="true"><div ref={bar} className="h-full w-full origin-top scale-y-0 bg-white/80" /></div>
              {FLOW.map((s, i) => (
                <li key={s.n} data-on={i === step} className="group py-1.5">
                  <button type="button" onClick={() => jump.current(i)} aria-current={i === step ? "step" : undefined} className="flex w-full items-baseline gap-4 text-left opacity-60 transition-opacity group-data-[on=true]:opacity-100">
                    <span className="mono w-6 text-[11px] text-ink3">{s.n}</span>
                    <span className="text-[15px] font-medium text-ink">{s.title}</span>
                    <span className="mono text-[11px] text-ink3">{s.t}</span>
                  </button>
                  <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[on=true]:grid-rows-[1fr]">
                    <p className="ml-10 max-w-[440px] overflow-hidden text-[13px] leading-[1.6] text-ink2"><span className="block pb-1 pt-1">{s.line}</span></p>
                  </div>
                </li>
              ))}
            </ol>
            {/* phones: swipe the steps */}
            <ol ref={swipe} className="-mx-6 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-6 pb-2 min-[900px]:hidden" aria-label="Steps, swipe">
              {FLOW.map((s, i) => (
                <li key={s.n} data-i={i} className="w-[78%] shrink-0 snap-start rounded-[2px] border border-white/10 p-4">
                  <div className="flex items-baseline gap-3"><span className="mono text-[11px] text-ink3">{s.n}</span><span className="text-[15px] font-medium text-ink">{s.title}</span><span className="mono text-[11px] text-ink3">{s.t}</span></div>
                  <p className="mt-2 text-[13px] leading-[1.6] text-ink2">{s.line}</p>
                </li>
              ))}
            </ol>
          </div>

          <div className="sheet relative overflow-hidden p-5">
            <div className="flex items-center justify-between">
              <span className="mono text-[11px] text-ink2">live record</span>
              <span className="mono flex overflow-hidden text-[11px] text-ink2"><span key={step} className="inline-block animate-[countin_.5s_cubic-bezier(0.22,1,0.36,1)]">{f.n}</span>&nbsp;/ 0{FLOW.length} ·&nbsp;<span key={"t" + step} className="inline-block animate-[countin_.5s_cubic-bezier(0.22,1,0.36,1)]">{f.t}</span></span>
            </div>
            <div className="hair my-3" />
            <span key={"h" + step} className="block animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)] text-[17px] font-medium text-ink">{f.head}</span>
            <div key={step} aria-live="polite" className="codeblock mt-3 min-h-[9.5em] animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)_.04s_both]">
              {f.body.map((l, i) => <span key={i} className={`block min-h-[1.75em] ${/✓|^paid /.test(l) ? "text-paid" : /bug proven/.test(l) ? "text-signal" : ""}`}>{linkHashes(l)}</span>)}
            </div>
            <div className="hair my-3" />
            <span className="mono block text-[11px] text-ink3">a real task · Robinhood Chain · {RUN.date}</span>
          </div>
        </div>

        <Sees step={step} />
      </Editorial>
    </section>
  );
}

/** Who can read what, right now: Browser · Server · Chain for the current step. Sealed items sit under frost. */
function Sees({ step }: { step: number }) {
  const manual = useManual();
  const FLOW = manual ? FLOW_MANUAL : FLOW_ESCROW;
  const SEES_BY_STEP = manual ? SEES_MANUAL : SEES_ESCROW;
  return (
    <div id="sees" data-scroll-to="#flow" tabIndex={-1} className="mt-5 grid grid-cols-1 overflow-hidden rounded-[2px] border border-white/10 outline-none focus-visible:border-white/40 sm:grid-cols-3" aria-label={`Who can read what at step ${FLOW[step].n}, ${FLOW[step].title}`}>
      {ZONES.map((z, i) => (
        <div key={z.name} className={`px-4 py-3 ${i ? "border-t border-white/10 sm:border-l sm:border-t-0" : ""}`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-medium text-ink">{z.name}</span>
            <span className="mono text-[10px] lowercase text-ink3">{z.who}</span>
          </div>
          <ul key={step} aria-live="polite" className="mono mt-2 flex min-h-[3.4em] animate-[recordin_.32s_cubic-bezier(0.16,1,0.3,1)] flex-wrap content-start gap-1.5 text-[11px]">
            {SEES_BY_STEP[step][i].map((x) => (
              <li key={x.t} className={`rounded-[4px] border px-1.5 py-0.5 ${x.sealed ? "frost-chip border-white/15 text-ink2" : x.t === "nothing yet" ? "border-transparent text-ink3" : "border-white/10 text-ink"}`}>
                {x.sealed ? <><span className="frost-text" aria-hidden="true">{x.t}</span><span className="sr-only">{x.t}, sealed</span> <span className="text-ink3">· sealed</span></> : x.t}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// where the track stands when a step is picked without scrolling (no pin)
const NODE_AT = [0.05, 0.25, 0.5, 0.75, 1];
