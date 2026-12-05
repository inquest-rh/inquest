"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BRAND, LINKS } from "@/lib/content";
import { XGlyph } from "@/components/ui/XGlyph";
import { Emblem } from "@/components/Emblem";
import { boot, connect, signOut, useSession } from "@/lib/app/session";
import { short } from "@/components/app/ui";

// The sidebar follows the engine: a requester seals, a worker breaks, the arbiter verifies.
type Item = { href: string; label: string; hint: string; count?: "open" | "workers" };
const STAGES: { n: string; verb: string; who: string; items: Item[] }[] = [
  { n: "01", verb: "Protect", who: "your contract", items: [
    { href: "/app", label: "Home", hint: "everything at a glance" },
    { href: "/app/post", label: "Post a bounty", hint: "3 quick steps" },
    { href: "/app/tasks", label: "My bounties", hint: "see what to do next" }
  ] },
  { n: "02", verb: "Hunt", who: "earn rewards", items: [
    { href: "/app/open", label: "Open bounties", hint: "waiting for a hunter", count: "open" },
    { href: "/app/work", label: "My hunts", hint: "your tries and rewards" }
  ] },
  { n: "03", verb: "Proof", who: "public record", items: [
    { href: "/app/workers", label: "Hunters", hint: "bugs found, rewards paid", count: "workers" },
    { href: "/app/arbiter", label: "The checker", hint: "replays every attack" }
  ] }
];

/** Live counts for the rail; null until the engine answers. */
function useCounts() {
  const [c, setC] = useState<{ open: number | null; workers: number | null }>({ open: null, workers: null });
  useEffect(() => {
    let dead = false;
    const load = () => Promise.all([
      fetch("/api/tasks").then((r) => r.json()).catch(() => null),
      fetch("/api/workers").then((r) => r.json()).catch(() => null)
    ]).then(([t, w]) => { if (!dead) setC({ open: Array.isArray(t?.tasks) ? t.tasks.length : null, workers: Array.isArray(w?.workers) ? w.workers.length : null }); });
    load();
    const id = setInterval(load, 20_000);
    return () => { dead = true; clearInterval(id); };
  }, []);
  return c;
}

function Account() {
  const s = useSession();
  return (
    <div className="reg border border-white/[0.09] bg-white/[0.015] p-4">
      <p className="mono text-[10px] uppercase tracking-[0.16em] text-ink3">wallet</p>
      {s.address ? (
        <>
          <p className="mono mt-2 text-[13px] text-ink" title={s.address}>{short(s.address)}</p>
          <p className="mt-2 flex items-center gap-2 text-[12px] text-paid"><i className="dot" /><span className="text-ink2">{s.unlocked ? "Connected" : "Connected · locked"}</span></p>
          <div className="mt-4 flex gap-3 border-t border-white/[0.07] pt-3">
            {!s.unlocked && <button onClick={connect} className="chip-btn">Unlock</button>}
            <button onClick={signOut} className="chip-btn">Sign out</button>
          </div>
        </>
      ) : (
        <>
          <button onClick={connect} disabled={!!s.busy} className="btn btn-white btn-sm mt-3 w-full justify-center">{s.busy ? "Check your wallet…" : "Connect wallet"}</button>
          <p className="mono mt-2 text-center text-[10.5px] text-ink3">free · no transaction</p>
          {s.error && <p className="mt-2 text-[11.5px] leading-[1.5] text-ink2">{s.error}</p>}
        </>
      )}
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname().replace(/\/$/, "") || "/app";
  const s = useSession();
  const [open, setOpen] = useState(false);
  const counts = useCounts();
  useEffect(() => { boot(); }, []);
  useEffect(() => { setOpen(false); }, [path]);
  const active = (href: string) => (href === "/app" ? path === "/app" : path === href || path.startsWith(href + "/") || (href === "/app/tasks" && path.startsWith("/app/task")));
  return (
    <div className="min-h-screen bg-void text-ink md:grid md:grid-cols-[268px_1fr]">
      <aside className={`${open ? "flex" : "hidden"} fixed inset-0 z-40 flex-col border-r border-white/[0.08] bg-[#08090b] px-5 py-6 md:sticky md:top-0 md:flex md:h-screen`}>
        <Link href="/" className="flex items-center gap-3 px-2"><Emblem size={22} /><span className="text-[15px] font-bold tracking-[0.02em]">{BRAND.name}</span></Link>
        <nav className="relative mt-10 flex-1 overflow-y-auto pr-1" aria-label="App">
          {/* the cable that runs through the three stages */}
          <span aria-hidden="true" className="absolute bottom-6 left-[11px] top-3 w-px bg-gradient-to-b from-white/25 via-white/10 to-transparent" />
          {STAGES.map((g) => (
            <div key={g.n} className="relative mb-8 last:mb-0">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="relative z-[1] grid h-[23px] w-[23px] place-items-center border border-white/20 bg-[#08090b] mono text-[9.5px] text-ink2">{g.n}</span>
                <p className="mono text-[10.5px] uppercase tracking-[0.18em] text-ink">{g.verb}</p>
              </div>
              <ul className="mt-2.5 space-y-px pl-[34px]">
                {g.items.map((i) => {
                  const on = active(i.href);
                  const n = i.count ? counts[i.count] : null;
                  return (
                    <li key={i.href} className="relative">
                      <span aria-hidden="true" className={`absolute -left-[23px] top-1/2 h-px transition-all duration-300 ${on ? "w-[18px] bg-white/60" : "w-[10px] bg-white/10"}`} />
                      <Link href={i.href} aria-current={on ? "page" : undefined}
                        className={`group block border-l px-3 py-2 transition-colors ${on ? "border-white bg-white/[0.05]" : "border-transparent hover:bg-white/[0.025]"}`}>
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`text-[14px] ${on ? "text-ink" : "text-ink2 group-hover:text-ink"}`}>{i.label}</span>
                          {n != null && <span className={`mono text-[10.5px] tabular-nums ${on ? "text-ink" : "text-ink3"}`}>{n}</span>}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <Account />
        {LINKS.x && <a href={LINKS.x} target="_blank" rel="noopener" className="mono mt-3 inline-flex items-center gap-2 text-[11px] text-ink3 transition-colors hover:text-ink"><XGlyph className="h-[11px] w-[11px]" />{LINKS.xHandle} ↗</a>}
        <button onClick={() => setOpen(false)} className="chip-btn mt-4 md:hidden">Close menu ×</button>
      </aside>
      <div className="min-w-0">
        <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3 md:px-10">
          <button onClick={() => setOpen(true)} className="chip-btn md:hidden">Menu ☰</button>
          <div className="mono ml-auto flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-ink3">
            {s.cfg ? <>
              <span className="flex items-center gap-2 text-paid"><i className="dot dot-live h-[6px] w-[6px]" /><span className="text-ink2">Live on Robinhood Chain</span></span>
              {s.cfg.feeBps != null && <span>fee {(s.cfg.feeBps / 100).toFixed(1)}%</span>}
            </> : s.ready ? <span>offline, try again soon</span> : <span>connecting…</span>}
          </div>
        </header>
        <main className="mx-auto max-w-[1180px] px-5 py-8 md:px-10 md:py-10">{children}</main>
      </div>
    </div>
  );
}
