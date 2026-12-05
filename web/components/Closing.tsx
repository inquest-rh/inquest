"use client";
import { BRAND, CLOSING, CLOSING_SUB_MANUAL, CTA, LINKS } from "@/lib/content";
import { useEngine, useManual, type EngineConfig } from "./ui/Bits";
import { Emblem } from "./Emblem";
import { OutLinks } from "./ui/OutLinks";
import { scrollToHash } from "./SmoothScroll";
import { Magnetic, SplitHeading } from "./motion/primitives";

/** The last band: the closing line on the left; the CTA and the link columns on the right. */
export function Closing() {
  const go = (href: string) => (e: React.MouseEvent) => { e.preventDefault(); scrollToHash(href); };
  const manual = useManual();
  return (
    <footer className="sec relative overflow-hidden bg-void !pb-8 !pt-0" aria-label="Closing and site links">
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-10 border-t border-white/10 pt-10 lg:grid-cols-[1.35fr_1fr]">
        <div>
          <SplitHeading lines={CLOSING.line} className="display text-[clamp(30px,4.6vw,68px)] tracking-[-0.02em] text-ink" />
          <p className="mt-4 max-w-[380px] text-[13.5px] leading-[1.65] text-ink2">{manual ? CLOSING_SUB_MANUAL : CLOSING.sub}</p>
          <div className="mt-5"><Magnetic><a href={CTA.href} className="btn btn-white">{CTA.label}</a></Magnetic></div>
        </div>
        <Links go={go} />
      </div>
      <div className="mx-auto mt-10 flex max-w-[1200px] flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
        <div className="flex items-center gap-3 text-ink2"><Emblem size={14} /><span className="text-[12px] font-semibold tracking-[0.04em]">{BRAND.name}</span></div>
        <div className="flex items-center gap-4">
          <p className="mono text-[10.5px] lowercase text-ink3">sealed bounties on robinhood chain · paid in usdg</p>
          <OutLinks size={13} tip="up" />
        </div>
      </div>
    </footer>
  );
}

type L = { label: string; href: string; ext?: boolean; tab?: string };

/** Small link columns. Links that have no target yet (no docs page, no repo) are left out, not faked. */
function Links({ go }: { go: (href: string) => (e: React.MouseEvent) => void }) {
  const cfg = useEngine<EngineConfig>("/api/config");
  const explorer = cfg?.explorerUrl && cfg.escrow ? `${cfg.explorerUrl.replace(/\/$/, "")}/address/${cfg.escrow}` : "";
  const cols: [string, L[]][] = [
    ["Product", [{ label: "How it works", href: "#flow" }, { label: "Pricing", href: "#pricing" }, { label: "Open app", href: "/app" }]],
    ["Developers", [
      ...(LINKS.docs ? [{ label: "Docs", href: LINKS.docs, ext: true }] : []),
      { label: "CLI", href: "#agents", tab: "cli" },
      ...(LINKS.npm ? [{ label: "npm", href: LINKS.npm, ext: true }] : []),
      { label: "API", href: "#agents", tab: "tasks" }, { label: "MCP", href: "#agents", tab: "mcp" },
      ...(LINKS.github ? [{ label: "GitHub", href: LINKS.github, ext: true }] : [])]],
    ["Trust", [
      { label: "Privacy", href: "#sees" },
      ...(LINKS.security ? [{ label: "Security", href: LINKS.security, ext: true }] : []),
      ...(explorer ? [{ label: "Contract on explorer", href: explorer, ext: true }] : []),
      ...(LINKS.terms ? [{ label: "Terms", href: LINKS.terms, ext: true }] : []),
      ...(LINKS.privacy ? [{ label: "Privacy", href: LINKS.privacy, ext: true }] : [])]],
    ["Contact", [
      ...(LINKS.x ? [{ label: `X · ${LINKS.xHandle}`, href: LINKS.x, ext: true }] : []),
      ...(LINKS.contact ? [{ label: LINKS.contactLabel, href: LINKS.contact, ext: true }] : [])]]
  ].filter(([, ls]) => (ls as L[]).length) as [string, L[]][];
  const click = (l: L) => (e: React.MouseEvent) => {
    if (!l.href.startsWith("#")) return;
    if (l.tab) window.dispatchEvent(new CustomEvent("agents-tab", { detail: l.tab }));
    go(l.href)(e);
  };
  return (
    <div className="grid grid-cols-2 gap-8 text-[12px] sm:grid-cols-4">
      {cols.map(([h, ls]) => (
        <nav key={h} aria-label={h}>
          <h2 className="mono text-[10.5px] text-ink3">{h}</h2>
          <ul className="mt-3 space-y-2">
            {ls.map((l) => (
              <li key={l.label}><a href={l.href} onClick={click(l)} {...(l.ext ? { target: "_blank", rel: "noopener" } : {})} className="link-draw text-[12.5px] text-ink2 hover:text-ink">{l.label}{l.ext ? " ↗" : ""}</a></li>
            ))}
          </ul>
        </nav>
      ))}
    </div>
  );
}
