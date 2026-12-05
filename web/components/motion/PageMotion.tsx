"use client";
// Page-wide quiet motion: section hairlines that draw on enter, blocks that settle once, and the chapter odometer.
import { useEffect } from "react";
import { useActiveSection } from "./primitives";

const AUTO = ".sec .bento, .sec .sheet, #sees, #flow .rounded-\\[14px\\], [data-settle]";

/** Marks `.sec` (hairline) and content blocks (settle: opacity + 8px, 40 ms stagger) as they enter, once. */
export function Settle() {
  useEffect(() => {
    const blocks = Array.from(document.querySelectorAll<HTMLElement>(AUTO));
    const secs = Array.from(document.querySelectorAll<HTMLElement>(".sec"));
    blocks.forEach((el) => {
      el.dataset.settle = "";
      const sibs = el.parentElement ? Array.from(el.parentElement.children).filter((c) => (c as HTMLElement).dataset.settle !== undefined) : [];
      el.style.setProperty("--i", String(Math.max(0, sibs.indexOf(el))));
    });
    const all = [...blocks, ...secs];
    if (!("IntersectionObserver" in window)) { all.forEach((el) => { el.dataset.in = ""; }); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = ""; io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    all.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}

const CHAPTERS = ["flow", "check", "agents", "pricing", "faq"];
/** "02 / 05" bottom left; the digit rolls when the chapter changes. Hidden in the hero. */
export function Chapter() {
  const active = useActiveSection(CHAPTERS);
  const i = active ? CHAPTERS.indexOf(active) : -1;
  return (
    <div aria-hidden="true" className={`mono pointer-events-none fixed bottom-5 left-6 z-40 hidden items-center text-[11px] text-ink3 transition-opacity duration-500 md:flex ${i < 0 ? "opacity-0" : "opacity-100"}`}>
      <span>0</span>
      <span className="relative inline-block h-[1.4em] overflow-hidden leading-[1.4em]">
        <span className="block transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]" style={{ transform: `translateY(${-Math.max(0, i) * 1.4}em)` }}>
          {CHAPTERS.map((_, k) => <span key={k} className="block">{k + 1}</span>)}
        </span>
      </span>
      <span>&nbsp;/ 0{CHAPTERS.length}</span>
    </div>
  );
}
