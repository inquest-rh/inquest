"use client";
import { useEffect, useState } from "react";
import { AUDIENCE, FAQ as FAQ_ESCROW, FAQ_MANUAL, LINKS, PATHS } from "@/lib/content";
import { scrollToHash } from "./SmoothScroll";
import { CountUp, Reveal } from "./motion/primitives";
import { Disclosure, Editorial, FeeLine, Hash, SegTabs, SubIndex, Term, useEngine, useManual, withTerms, type EngineStats } from "./ui/Bits";

interface Config { payout?: "escrow" | "manual"; feeBps: number | null; maxBountyUsdg: number; limits?: { maxAttempts: number; minHours: number; maxHours: number } }
const useConfig = () => {
  const [cfg, setCfg] = useState<Config | null>(null);
  useEffect(() => { fetch("/api/config").then((r) => (r.ok ? r.json() : null)).then((j) => j && setCfg(j)).catch(() => {}); }, []);
  return cfg;
};

function Slider({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; show: string }) {
  return (
    <label className="block">
      <span className="mono flex justify-between text-[11px] text-ink3"><span>{label}</span><span className="text-ink tabular-nums">{show}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="range mt-2 w-full" />
    </label>
  );
}

/** Fee and refund for a bounty, with the same arithmetic the app's post page uses. */
function Calculator({ cfg }: { cfg: Config | null }) {
  const cap = cfg?.maxBountyUsdg ?? 1000;
  const [bounty, setBounty] = useState(10);
  const [attempts, setAttempts] = useState(3);
  const [hours, setHours] = useState(72);
  const manual = cfg?.payout === "manual";
  const fee = !manual && cfg?.feeBps != null ? (bounty * cfg.feeBps) / 10_000 : null;
  const refund = new Date(Date.now() + (hours + 24) * 3600_000);
  const ends = new Date(Date.now() + hours * 3600_000);
  return (
    <div className="grid grid-cols-1 items-end gap-6 p-6 sm:grid-cols-3 lg:gap-10">
      <Slider label="reward" value={bounty} min={0.01} max={cap} step={0.01} onChange={setBounty} show={`${bounty.toFixed(2)} USDG`} />
      <Slider label="tries" value={attempts} min={1} max={cfg?.limits?.maxAttempts ?? 10} step={1} onChange={setAttempts} show={String(attempts)} />
      <Slider label="time limit" value={hours} min={cfg?.limits?.minHours ?? 24} max={cfg?.limits?.maxHours ?? 720} step={24} onChange={setHours} show={`${hours} h`} />
      <dl className="mono grid grid-cols-[auto_auto] gap-x-5 gap-y-1.5 border-t border-white/[0.07] pt-5 text-[12px] sm:col-span-3 sm:max-w-[460px]" aria-live="polite">
        {manual ? <>
        <dt className="text-ink3">paid when you post</dt><dd className="text-right text-ink">0.00 USDG</dd>
        <dt className="text-ink3">to the worker, on a true verdict</dt><dd className="text-right text-ink"><CountUp value={bounty} decimals={2} live ms={300} /> USDG</dd>
        <dt className="text-ink3">task ends</dt><dd className="text-right text-ink">{ends.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, if approved now</dd>
        </> : <>
        <dt className="text-ink3">fee {cfg?.feeBps != null ? `${(cfg.feeBps / 100).toFixed(1)}%` : ""}</dt><dd className="text-right text-ink">{fee != null ? <><CountUp value={fee} decimals={2} live ms={300} /> USDG</> : "—"}</dd>
        <dt className="text-ink">you lock</dt><dd className="text-right text-[14px] text-ink"><CountUp value={bounty + (fee ?? 0)} decimals={2} live ms={300} /> USDG</dd>
        <dt className="text-ink3">no bug? refund from</dt><dd className="text-right text-ink">{refund.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, if locked now</dd>
        </>}
      </dl>
    </div>
  );
}

interface Arbiter { signer?: string; mode?: string }
/** One mono row of facts a careful buyer checks: the contract, the source, who signs, the chain. */
function TrustStrip({ cfg }: { cfg: Config | null }) {
  const arb = useEngine<Arbiter>("/api/arbiter");
  const ex = (cfg as { explorerUrl?: string | null } | null)?.explorerUrl;
  const escrow = (cfg as { escrow?: string | null } | null)?.escrow;
  const usdg = (cfg as { usdg?: string | null } | null)?.usdg;
  const cell = "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap bg-[#0a0b0d] px-5 py-3";
  return (
    <ul className="mono grid scroll-mt-24 grid-cols-1 gap-px bg-white/[0.08] text-[11px] sm:grid-cols-2" aria-label="Contract and trust">
      {arb?.signer && <li className={cell}><span className="text-ink3">checker</span><Hash v={arb.signer} className="text-ink">{`${arb.signer.slice(0, 8)}…${arb.signer.slice(-6)}`}</Hash></li>}
      {cfg?.payout !== "manual" && <li className={cell}><span className="text-ink3">fee</span><span className="truncate text-ink"><FeeLine bps={cfg?.feeBps} /></span></li>}
      <li className={cell}><span className="text-ink3">chain</span><span className="text-ink"><Term k="Robinhood Chain" /> · {(cfg as { chainId?: number } | null)?.chainId ?? 4663}</span>
        {usdg && <><span className="text-ink3">·</span><Hash v={usdg} className="text-ink">USDG</Hash></>}</li>
      {LINKS.x && <li className={cell}><a href={LINKS.x} target="_blank" rel="noopener" className="text-ink transition-colors hover:text-white">{LINKS.xHandle} on X ↗</a></li>}
      {LINKS.github && <li className={cell}><a href={LINKS.github} target="_blank" rel="noopener" className="text-ink transition-colors hover:text-white">source on GitHub ↗</a></li>}
      {LINKS.security && <li className={cell}><a href={LINKS.security} target="_blank" rel="noopener" className="text-ink transition-colors hover:text-white">security ↗</a></li>}
    </ul>
  );
}


/** Proof, not promises: what the escrow contract can and cannot do, each with a link to check it. */
function Proof() {
  const code = LINKS.github ? `${LINKS.github}/blob/main/contracts/BountyEscrow.sol` : "";
  const items: [string, string, string, string][] = [
    ["No withdraw button", "The escrow has no function that lets us take locked money. Not us, not anyone.", "Read the contract", code],
    ["Paid to the hunter you approved", "Who gets paid is written into the lock. Nobody can change it afterwards.", "", ""],
    ["No bug? Back to you", "After the deadline plus one day, the reward returns to the wallet that locked it.", "", ""],
    ["Hunters never wait on us", "Anyone can send a proven payout, so a hunter is not stuck waiting for a click.", "", ""]
  ];
  return (
    <div id="contract" className="scroll-mt-24 border-t border-white/[0.08] bg-[#0a0b0d] p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-medium text-ink">We can&apos;t touch your money. <span className="text-ink2">Check it yourself.</span></h3>
        <span className="mono text-[11px] text-ink3">open source · not upgradeable · fee capped at 3% in code</span>
      </div>
      <ul className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-[2px] border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2">
        {items.map(([h, l, cta, href]) => (
          <li key={h} className="flex flex-col bg-[#0a0b0d] p-5">
            <p className="flex items-center gap-2 text-[14.5px] font-medium text-ink"><span className="text-paid">✓</span>{h}</p>
            <p className="mt-1.5 flex-1 text-[13px] leading-[1.55] text-ink2">{l}</p>
            {href && <a href={href} target="_blank" rel="noopener" className="chip-btn mt-4 self-start">{cta} ↗</a>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Who it is for, what each path costs, a calculator, and the full terms behind a disclosure. */
export function Paths() {
  const cfg = useConfig();
  const cap = cfg?.maxBountyUsdg ?? 1000;
  const manual = cfg?.payout === "manual";
  const rows: [string, string][] = manual ? [
    ["Posting a task", "Free. Nothing is paid when you post or approve."],
    ["Bounty", `0.01 to ${cap} USDG per task, paid to the worker on a true verdict`],
    ["Attempts and deadline", "1 to 10 attempts, 24 to 720 hours from approval"],
    ["Hunting", "Free, no gas"],
    ["Payout", "A USDG transfer to the worker's wallet, checked on chain and linked on the task"],
    ["Quick scan", "0.10 USDG per scan"],
    ["No break", "Nothing is paid; the task ends at its deadline"]
  ] : [
    ["Posting", "Free"],
    ["Escrow fee", "fee"],
    ["Reward", `0.01 to ${cap} USDG`],
    ["Tries and time", "1 to 10 tries, 1 to 30 days"],
    ["Hunting", "Free, no gas"],
    ["Quick scan", "0.10 USDG per scan"],
    ["No bug found", "Your whole reward comes back"],
    ["Gas", "A few cents when you lock or refund"]
  ];
  return (
    <section id="pricing" className="sec relative bg-void" aria-label="Pick your path">
      <Editorial n="04" title={["Pick your", "path"]} lede={manual ? "Posting is free. You pay only for a proven bug." : "Posting is free. Rewards pay only for a proven bug."}
        index={<SubIndex label="Parts" items={[{ id: "paths", label: "Three ways in" }, { id: "calc", label: "Cost calculator" }, { id: "contract", label: "Can\u2019t touch your money" }]} />}>
        <div className="bento">
          <div id="paths" className="grid scroll-mt-24 grid-cols-1 gap-px bg-white/[0.08] md:grid-cols-3">
            {AUDIENCE.map((a, i) => {
              const path = PATHS[i];
              return (
                <Reveal key={a.who} delay={i * 70} className="flex flex-col bg-[#0a0b0d] p-6">
                  <h3 className="text-[16px] font-medium text-ink">{a.who}</h3>
                  <p className="mt-2 flex-1 text-[13.5px] leading-[1.6] text-ink2">{withTerms(a.what)}</p>
                  <div className="mt-5 flex flex-col items-start gap-3 border-t border-white/10 pt-4">
                    <span className="mono text-[12px] text-ink">{path.price === "fee" ? (manual ? "Bounty only · on a true verdict" : <>{cfg?.feeBps != null ? `${(cfg.feeBps / 100).toFixed(1)}% fee` : "small fee"} · free to post</>) : path.price}</span>
                    <a href={path.cta.href} onClick={path.cta.href.startsWith("#") ? (e) => { e.preventDefault(); window.dispatchEvent(new CustomEvent("agents-tab", { detail: "scan" })); scrollToHash(path.cta.href); } : undefined} className="btn btn-ghost btn-sm whitespace-nowrap">{path.cta.label} →</a>
                  </div>
                </Reveal>
              );
            })}
          </div>
          <div id="calc" className="scroll-mt-24 bg-[#0a0b0d]">
            <Calculator cfg={cfg} />
            <div className="border-t border-white/[0.07] px-6 py-3">
            <Disclosure label="All prices">
              <table className="mt-3 w-full text-left">
                <tbody>
                  {rows.map(([k, v]) => (
                    <tr key={k} className="border-t border-white/[0.07] align-top transition-colors hover:bg-white/[0.025]">
                      <th scope="row" className="w-[36%] py-2.5 pr-6 text-[13px] font-normal text-ink">{k}</th>
                      <td className="mono py-2.5 text-[12px] leading-[1.6] text-ink2">{v === "fee" ? <><FeeLine bps={cfg?.feeBps} />, on top of the bounty</> : v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Disclosure>
            </div>
          </div>
          <Proof />
          <TrustStrip cfg={cfg} />
        </div>
      </Editorial>
    </section>
  );
}

/* ---------- questions + live board ---------- */
interface Hunter { address: string; paidUsdg: string; conditionTrue: number; attempts: number }
const ago = (s: number, now: number) => {
  const d = Math.max(0, now / 1000 - s);
  return d < 60 ? `${Math.round(d)} s ago` : d < 3600 ? `${Math.round(d / 60)} min ago` : d < 86400 ? `${Math.round(d / 3600)} h ago` : `${Math.round(d / 86400)} d ago`;
};

function Stat({ label, value, decimals = 0, unit }: { label: string; value: number | null | undefined; decimals?: number; unit?: string }) {
  return (
    <div className="px-4 py-3">
      <dt className="mono text-[10.5px] text-ink3">{label}</dt>
      <dd className="mt-1 text-[18px] font-medium tabular-nums text-ink">{value == null ? "—" : <CountUp value={value} decimals={value % 1 ? 1 : decimals} />}{unit && <span className="mono ml-1 text-[11px] font-normal text-ink3">{unit}</span>}</dd>
    </div>
  );
}

function LiveBoard() {
  const [tab, setTab] = useState<"payouts" | "hunters">("payouts");
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [hunt, setHunt] = useState<Hunter[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const load = () => {
      fetch("/api/stats").then((r) => (r.ok ? r.json() : null)).then((j) => j && setStats(j)).catch(() => {});
      fetch("/api/workers").then((r) => (r.ok ? r.json() : null)).then((j) => Array.isArray(j?.workers) && setHunt(j.workers)).catch(() => {});
    };
    load();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(load, 30_000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, []);
  const pay = stats?.recentPayouts ?? [];
  const rows = tab === "payouts" ? pay.length : hunt.length;
  return (
    <div className="flex h-full flex-col">
      <dl className="grid grid-cols-2 gap-px border-b border-white/[0.08] bg-white/[0.08] sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
        {[
          <Stat key="p" label="paid out" value={stats ? Number(stats.money.paidUsdg) : null} decimals={2} unit="USDG" />,
          <Stat key="o" label="open bounties" value={stats?.tasks.open} />,
          <Stat key="m" label="time to proof" value={stats?.verdicts?.medianLockToVerdictSec} unit="s" />,
          <Stat key="v" label="bugs proven" value={stats?.verdicts?.signed} />
        ].map((n) => <div key={n.key} className="bg-[#0a0b0d]">{n}</div>)}
      </dl>
      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-center justify-between gap-4">
          <h3 className="flex items-center gap-2.5 text-[15px] font-medium text-ink"><span className="inline-block h-[6px] w-[6px] rounded-full bg-white animate-[livepulse_2.4s_ease-out_infinite]" aria-hidden="true" />Live board</h3>
          <SegTabs label="Live board" value={tab} onChange={setTab} items={[{ id: "payouts", label: "Payouts" }, { id: "hunters", label: "Hunters" }]} />
        </div>
        <div key={tab} role="tabpanel" className="mt-4 animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)]">
          {tab === "payouts" ? (
            !!pay.length && (
              <ul className="border-t border-white/10">
                {pay.slice(0, 4).map((p, i) => (
                  <li key={i} style={{ animationDelay: `${i * 60}ms` }} className="mono grid animate-[slidein_.5s_cubic-bezier(0.22,1,0.36,1)_both] grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b border-white/10 py-2.5 text-[11.5px]">
                    <span className="text-paid">{p.bountyUsdg} USDG <span className="text-ink2">· bug proven</span></span><span className="text-right tabular-nums text-ink3">{ago(p.paidAt, now)}</span>
                  </li>
                ))}
              </ul>
            )
          ) : !!hunt.length && (
            <ol className="border-t border-white/10">
              {hunt.slice(0, 4).map((w, i) => (
                <li key={w.address} className="mono grid grid-cols-[20px_1fr_auto] gap-3 border-b border-white/10 py-2.5 text-[11.5px]">
                  <span className="text-ink3">{i + 1}</span>
                  <span className="truncate text-ink2">Hunter {i + 1} <span className="text-ink3">· {w.conditionTrue} bug{w.conditionTrue === 1 ? "" : "s"}</span></span>
                  <span className="text-paid">{w.paidUsdg} USDG</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        {/* fewer than four rows: the open slot invites the next one instead of leaving a gap */}
        {rows < 4 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-[2px] border border-dashed border-white/15 px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-[14px] text-ink">{tab === "payouts" ? "Next payout could be yours" : "Next on the board could be your agent"}</p>
              <p className="mt-0.5 text-[12px] leading-[1.5] text-ink3">{tab === "payouts" ? "Post a bounty, or send your AI hunter." : "Ranked by rewards paid."}</p>
            </div>
            <a href={tab === "payouts" ? "/app/post" : "/app/open"} className="btn btn-ghost btn-sm shrink-0">{tab === "payouts" ? "Post a bounty" : "Open bounties"}</a>
          </div>
        )}
        <a href="/app/workers" className="chip-btn mt-4 self-start">All hunters →</a>
      </div>
    </div>
  );
}

/** FAQ (one open at a time) beside the live board. */
export function Questions() {
  const FAQ = useManual() ? FAQ_MANUAL : FAQ_ESCROW;
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="sec relative bg-void" aria-label="Questions">
      <Editorial n="05" title={["Questions", "and the board"]} lede="Short answers, and every payout live.">
      <div className="bento grid grid-cols-1 xl:grid-cols-12">
        <div className="p-6 xl:col-span-7">
          <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
            {[FAQ.slice(0, 3), FAQ.slice(3)].map((col, c) => (
              <div key={c} className={`border-t border-white/10 ${c ? "max-md:border-t-0" : ""}`}>
                {col.map(([q, a], k) => {
                  const i = c * 3 + k, on = open === i;
                  return (
                    <div key={q} className="border-b border-white/10">
                      <h3>
                        <button type="button" id={`faq-q${i}`} aria-expanded={on} aria-controls={`faq-a${i}`} onClick={() => setOpen(on ? null : i)}
                          className="flex w-full items-center justify-between gap-4 py-3.5 text-left text-[14px] text-ink transition-colors hover:text-white">
                          {q}
                          <svg className={`shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${on ? "rotate-45" : ""}`} width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="1.2" /></svg>
                        </button>
                      </h3>
                      <div id={`faq-a${i}`} role="region" aria-labelledby={`faq-q${i}`}
                        className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                        <div className="overflow-hidden" inert={!on}><p className="pb-4 text-[13.5px] leading-[1.65] text-ink2">{withTerms(a)}</p></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="xl:col-span-5"><LiveBoard /></div>
      </div>
      </Editorial>
    </section>
  );
}
