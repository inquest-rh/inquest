"use client";
import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { TEMPLATES } from "@/lib/content";
import { TYPE } from "@/lib/anim";
import { CountUp } from "./motion/primitives";
import { Crosshair, Editorial, SegTabs, SubIndex, linkHashes, useManual, withTerms } from "./ui/Bits";

// "20.000 ETH" -> 20 with 3 decimals, so ETH values can count; other examples swap whole
const num = (v: string) => { const m = /^([\d.]+) ETH$/.exec(v); return m ? { n: parseFloat(m[1]), d: (m[1].split(".")[1] || "").length } : null; };

function Value({ before, after, on }: { before: string; after: string; on: boolean }) {
  const a = num(before), b = num(after);
  if (a && b) return <><CountUp value={on ? b.n : a.n} from={a.n} decimals={b.d} live ms={900} /> ETH</>;
  return <span key={String(on)} className="inline-block animate-[countin_.45s_cubic-bezier(0.22,1,0.36,1)]">{on ? after : "…"}</span>;
}

/** The result stamp once both replays agree. */
function Stamp() {
  return <span className="stamp mono inline-flex items-center gap-2 border border-signal/70 px-2 py-1 text-[10.5px] uppercase tracking-[0.14em] text-signal"><i className="dot h-[6px] w-[6px]" /><span className="text-ink">bug proven · signed</span></span>;
}

/** Before → after for the picked condition: dashed box before the exploit, solid once the condition is true. */
function StateDiagram({ t }: { t: (typeof TEMPLATES)[number] }) {
  const box = (lines: string[], solid: boolean, label: string) => (
    <div className={`min-w-0 flex-1 rounded-[2px] px-3 py-2.5 ${solid ? "border border-signal/60 bg-signal/[0.06]" : "border border-dashed border-white/25"}`}>
      <span className="mono block text-[10px] text-ink3">{label}</span>
      <span className={`mono mt-1 block truncate text-[12px] ${solid ? "text-ink" : "text-ink2"}`}>{lines[0]}</span>
      {lines[1] && <span className="mono block text-[10.5px] text-ink3">{lines[1]}</span>}
    </div>
  );
  return (
    <figure className="mt-5 animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)]" aria-label={`${t.state.subject}: before ${t.state.before.join(" ")}, after ${t.state.after.join(" ")}`}>
      <figcaption className="mono text-[10.5px] text-ink3">{t.state.subject}</figcaption>
      <div className="mt-2 flex items-center gap-2">
        {box(t.state.before, false, "before the attack")}
        <div className="flex shrink-0 flex-col items-center px-1" aria-hidden="true">
          <span className="mono text-[9.5px] text-ink3">attack</span>
          <svg width="56" height="10" viewBox="0 0 56 10" className="mt-1"><path d="M0 5 H52 M47 1 L52 5 L47 9" fill="none" stroke="rgba(244,246,249,0.6)" strokeWidth="1" className="state-arrow" /></svg>
        </div>
        {box(t.state.after, true, "after the attack")}
      </div>
      
    </figure>
  );
}

/** The three condition templates; on the right the two runs that must agree, or the signed verdict. */
export function CheckSection() {
  const root = useRef<HTMLElement>(null);
  const [sel, setSel] = useState(0);
  const [view, setView] = useState<"runs" | "verdict">("runs");
  const [after, setAfter] = useState(false);
  const rails = useRef<(HTMLDivElement | null)[]>([]);
  const seen = useRef(false);

  // the rails explain the check: deploy, read, run the exploit, read again, on both chains
  const play = () => {
    const els = rails.current.filter(Boolean);
    if (!els.length) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { gsap.set(els, { scaleX: 1 }); setAfter(true); return; }
    setAfter(false);
    const tl = gsap.timeline();
    tl.set(els, { scaleX: 0 });
    els.forEach((r, k) => tl.to(r, { scaleX: 1, duration: 1.2, ease: "power2.inOut" }, 0.1 + k * 0.15));
    tl.add(() => setAfter(true), 1.3);
  };
  useEffect(() => { if (seen.current && view === "runs") play(); }, [sel, view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.timeline({ scrollTrigger: { trigger: ".c-rails", start: "top 80%", once: true, onEnter: () => { seen.current = true; play(); } } });
    }, root);
    return () => ctx.revert();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const t = TEMPLATES[sel];
  return (
    <section id="check" ref={root} className="sec relative isolate bg-void" aria-label="The check">
      <div className="tech-grid -z-10" aria-hidden="true" />
      <Editorial n="02" title={["Proven", "or not paid"]} lede="You say what broken means. Every attack is replayed twice."
>
        <div className="bento grid grid-cols-1 xl:grid-cols-12">
          <div className="flex flex-col p-6 xl:col-span-5">
            <SegTabs label="Condition templates" value={t.id} onChange={(id) => setSel(TEMPLATES.findIndex((x) => x.id === id))} items={TEMPLATES.map((x) => ({ id: x.id, label: x.name }))} />
            <p key={sel} className="mt-6 min-h-[2.6em] animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)] text-[20px] font-medium leading-[1.3] tracking-[-0.01em] text-ink">{t.say}</p>
            <p className="mt-2 text-[13px] text-ink3">You pick this when you post. Nobody can change it later.</p>
            <div className="mt-auto"><StateDiagram key={sel} t={t} /></div>
          </div>

          <div className="c-rails flex flex-col p-6 xl:col-span-7 xl:min-h-[452px]">
            <div className="flex items-center justify-between gap-4">
              <span className="mono hidden text-[11px] text-ink3 lg:inline">{view === "runs" ? "same attack · two fresh chains" : "signed verdict"}</span>
              {view === "runs" && <button onClick={play} className="chip-btn shrink-0">Replay again ↻</button>}
            </div>
            <Crosshair className="mt-5 flex-1"><div key={view} role="tabpanel" className="animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)]">
              {view === "runs" ? (
                <>
                  <span className="mono text-[11px] text-ink3 lg:hidden">two replays</span>
                  <div className="mt-4 space-y-5 lg:mt-0">
                    {[1, 2].map((r, k) => (
                      <div key={r}>
                        <div className="flex items-baseline justify-between gap-4">
                          <span className="mono text-[11px] text-ink2">replay {r}</span>
                          <span className="mono text-[12px] tabular-nums text-ink"><span className="text-ink3">{t.example.before} →</span> <Value key={sel} before={t.example.before} after={t.example.after} on={after} /></span>
                        </div>
                        <div className="relative mt-3 h-px bg-white/10">
                          <div ref={(e) => { rails.current[k] = e; }} className="absolute inset-0 origin-left scale-x-0 bg-white/80" />
                          {[0, 0.33, 0.66, 1].map((p) => <span key={p} className="absolute top-1/2 h-[7px] w-px -translate-y-1/2 bg-white/30" style={{ left: `${p * 100}%` }} />)}
                        </div>
                        <div className="mono mt-2 flex justify-between text-[10px] text-ink3"><span>fresh chain</span><span>check</span><span>attack</span><span>check again</span></div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-7 flex min-h-[1.6em] items-center gap-2.5 border-t border-white/[0.07] pt-5 text-[15px]" aria-live="polite">{after ? <><span className="text-paid">✓ ✓</span><span className="text-ink">Both replays agree: the bug is real.</span></> : <span className="text-ink3">Replaying the attack…</span>}</p>
                  <div className="mt-auto min-h-[30px] pt-4">{after && <Stamp />}</div>
                </>
              ) : null}
            </div></Crosshair>
          </div>
        </div>
      </Editorial>
    </section>
  );
}
