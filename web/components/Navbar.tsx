"use client";
import { useEffect, useRef, useState } from "react";
import { BRAND, CTA, LINKS, NAV } from "@/lib/content";
import { OutLinks } from "./ui/OutLinks";
import { HEADER } from "@/lib/anim";
import { ProgressEmblem } from "./Emblem";
import { autoScroll, scrollToHash } from "./SmoothScroll";
import { useActiveSection } from "./motion/primitives";
import { onWorldMove } from "./World";

/** The escrow address, once the engine has one: a chip that copies it. */
function EscrowChip() {
  const [addr, setAddr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { fetch("/api/config").then((r) => (r.ok ? r.json() : null)).then((j) => j?.escrow && setAddr(j.escrow)).catch(() => {}); }, []);
  if (!addr) return null;
  return (
    <button onClick={() => navigator.clipboard?.writeText(addr).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); })} title={`Escrow contract ${addr}. Click to copy.`}
      className="mono hidden h-[34px] items-center gap-2 rounded-[2px] border border-white/20 bg-white/[0.08] px-3 text-[11px] text-ink backdrop-blur-md transition-colors hover:border-white/40 xl:inline-flex">
      <span className="text-ink3">escrow</span>{done ? "copied" : `${addr.slice(0, 6)}…${addr.slice(-4)}`}
    </button>
  );
}

/** The token CA, once the owner has posted it: a chip with the ticker that copies the address. */
function TokenChip() {
  const [t, setT] = useState<{ ca: string; symbol: string | null } | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { fetch("/api/token").then((r) => (r.ok ? r.json() : null)).then((j) => j?.ca && setT(j)).catch(() => {}); }, []);
  if (!t) return null;
  return (
    <button onClick={() => navigator.clipboard?.writeText(t.ca).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); })} title={`Token contract ${t.ca}. Click to copy.`}
      className="mono hidden h-[34px] items-center gap-2 rounded-[2px] border border-white/20 bg-white/[0.08] px-3 text-[11px] text-ink backdrop-blur-md transition-colors hover:border-white/40 lg:inline-flex">
      <span className="text-ink3">{t.symbol ? `$${t.symbol}` : "CA"}</span>{done ? "copied" : `${t.ca.slice(0, 6)}…${t.ca.slice(-4)}`}
    </button>
  );
}

const IDS = NAV.map((n) => n.href.slice(1));

/**
 * Sticky header: clear over the hero, a blurred glass bar once you scroll, hidden while scrolling down and back
 * on the way up. The active section is underlined, and the underline slides between links.
 */
export function Navbar() {
  const [glass, setGlass] = useState(false);
  const [hidden, setHidden] = useState(false);
  const active = useActiveSection(IDS);
  const links = useRef<(HTMLAnchorElement | null)[]>([]);
  const bar = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // on the canvas: glass once the view leaves the hub; the header never hides
  useEffect(() => onWorldMove((m) => setGlass(m.away > 0.06)), []);
  useEffect(() => {
    let last = window.scrollY, raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        setGlass(y > HEADER.glassAfter);
        if (performance.now() < autoScroll.until) { setHidden(false); last = y; }
        else if (Math.abs(y - last) > 6) { setHidden(y > last && y > HEADER.hideAfter); last = y; }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  // slide the underline under the active link: transform only
  useEffect(() => {
    const i = IDS.indexOf(active || "");
    const el = links.current[i], b = bar.current, ul = list.current;
    if (!b || !ul) return;
    if (!el) { b.style.opacity = "0"; return; }
    const lr = ul.getBoundingClientRect(), r = el.getBoundingClientRect();
    b.style.opacity = "1";
    b.style.transform = `translate3d(${r.left - lr.left}px, 0, 0) scaleX(${r.width})`;
  }, [active]);

  const go = (href: string) => (e: React.MouseEvent) => { e.preventDefault(); setHidden(false); scrollToHash(href); };
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition-[transform,background-color,border-color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${hidden ? "-translate-y-full" : ""} ${glass ? "border-b border-white/10 bg-[#08090b]/70 backdrop-blur-xl" : "border-b border-transparent"}`}
      onFocus={() => setHidden(false)}>
      <nav className={`mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-6 transition-[height] duration-500 md:px-16 ${glass ? "h-16" : "h-24"}`} aria-label="Main">
        <a href="#top" onClick={go("#top")} className="flex items-center gap-3 text-ink" aria-label={`${BRAND.name} home`}>
          <ProgressEmblem size={26} />
          <span className="text-[15px] font-bold tracking-[0.02em]">{BRAND.name}</span>
        </a>
        <ul ref={list} className="relative hidden items-center gap-9 lg:flex">
          {NAV.map((n, i) => (
            <li key={n.href}>
              <a ref={(e) => { links.current[i] = e; }} className={`navlink ${active === IDS[i] ? "!text-ink" : ""}`} href={n.href} onClick={go(n.href)} aria-current={active === IDS[i] ? "location" : undefined}>{n.label}</a>
            </li>
          ))}
          <span ref={bar} aria-hidden="true" className="pointer-events-none absolute -bottom-[7px] left-0 h-px w-px origin-left bg-white opacity-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]" />
        </ul>
        <div className="flex items-center gap-3">
          <TokenChip />
          <OutLinks className="hidden md:flex" size={13} />
          <a href="/app" className="navlink hidden sm:inline">Open app</a>
          <a href={CTA.href} className="btn btn-white btn-sm">{CTA.label}</a>
        </div>
      </nav>
    </header>
  );
}
