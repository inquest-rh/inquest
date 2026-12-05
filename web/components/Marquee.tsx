"use client";
import { CountUp } from "./motion/primitives";
import { FeeLine, useEngine, withTerms, type EngineConfig, type EngineStats } from "./ui/Bits";

const FACTS = [
  "X25519 + HKDF-SHA256 + AES-256-GCM · core/sealing.mjs in your tab",
  "2 fresh Hardhat chains per check",
  "Verdicts signed as EIP-712",
  "Refund opens at deadline + 1 day",
  "Bounties 0.01 to 1,000 USDG",
  "Scan · 0.10 USDG per call over x402",
  "13 MCP tools",
  "USDG on Robinhood Chain · 4663"
];

/**
 * The one strip at the foot of the hero: live numbers from the engine first, then the fixed facts.
 * It drifts slowly, stops under the cursor and for reduced motion.
 */
export function Marquee() {
  const cfg = useEngine<EngineConfig>("/api/config");
  const st = useEngine<EngineStats>("/api/stats");
  const live: React.ReactNode[] = [];
  if (st) {
    live.push(<><CountUp value={Number(st.money.paidUsdg)} decimals={2} live /> USDG paid out</>);
    live.push(<><CountUp value={st.tasks.paid} live /> tasks paid</>);
    if (st.verdicts?.medianLockToVerdictSec != null) live.push(<>median <CountUp value={st.verdicts.medianLockToVerdictSec} decimals={st.verdicts.medianLockToVerdictSec % 1 ? 1 : 0} live /> s from lock to verdict</>);
  }
  const manual = cfg?.payout === "manual";
  if (!manual) live.push(<>escrow fee <FeeLine bps={cfg?.feeBps} /></>);
  // with manual payouts nothing is locked, so there is no refund to time
  const facts = manual ? FACTS.filter((f) => !f.startsWith("Refund")) : FACTS;
  const row = (hidden: boolean) => [...live.map((n, i) => ({ k: "l" + i, n, on: true })), ...facts.map((f) => ({ k: f, n: hidden ? f : withTerms(f), on: false }))].map((x) => (
    <span key={x.k} className={`mono flex shrink-0 items-center gap-6 pr-6 text-[11.5px] ${x.on ? "text-ink" : "text-ink2"}`}>
      {x.on && <i className="inline-block h-[5px] w-[5px] rounded-full bg-white animate-[livepulse_2.4s_ease-out_infinite]" aria-hidden="true" />}
      {x.n}<i className="inline-block h-[5px] w-[5px] bg-white/35" aria-hidden="true" />
    </span>
  ));
  return (
    <div className="marquee group relative overflow-hidden border-t border-white/10 py-4" aria-label="Facts and live numbers">
      <div className="flex w-max animate-[marquee_80s_linear_infinite] group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] motion-reduce:animate-none">
        <div className="flex">{row(false)}</div><div className="flex" aria-hidden="true">{row(true)}</div>
      </div>
    </div>
  );
}
