"use client";
import { api, useSession } from "@/lib/app/session";
import { Copy, Notice, Outcome, PageHead, Panel, useLoad } from "@/components/app/ui";
import { OUTCOMES } from "@/lib/content";

interface Arb { mode: string; version: string; sealingPublicKey: string; signer: string; chainId: number; escrow: string | null; chain: string }

function Row({ k, v }: { k: string; v: string | null }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-white/[0.07] py-3 last:border-0 sm:grid-cols-[170px_1fr_auto] sm:items-center">
      <dt className="mono text-[11.5px] text-ink3">{k}</dt>
      <dd className="mono break-all text-[12.5px] text-ink">{v ?? "—"}</dd>
      {v && <Copy text={v} />}
    </div>
  );
}

export default function Arbiter() {
  const s = useSession();
  const { data: a, error } = useLoad<Arb>(() => api("GET", "/api/arbiter"));
  return (
    <>
      <PageHead kicker="proof" title="The checker" sub="Every attack is replayed twice. Both must agree before anyone is paid." />
      {error ? <Notice kind="error">{error}</Notice> : !a ? <p className="mono text-[12px] text-ink3">loading…</p> : (
        <div className="space-y-4">
          {/* how a payout is decided, as four stops */}
          <ol className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[["Attack", "sent by a hunter", "text-ink2"], ["Replay 1", "on a fresh chain", "text-live"], ["Replay 2", "on another fresh chain", "text-live"], ["Paid", "only if both agree", "text-paid"]].map(([h, l, c], i) => (
              <li key={h} className="rounded-[2px] border border-white/10 bg-[#09090b] p-5">
                <span className={`flex items-center gap-2 ${c}`}><i className="dot" /><span className="mono text-[11px] text-ink3">0{i + 1}</span></span>
                <p className="mt-5 text-[17px] font-medium text-ink">{h}</p>
                <p className="mt-1 text-[13px] text-ink2">{l}</p>
              </li>
            ))}
          </ol>
          <Panel title="Possible results">
            <ul className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">{OUTCOMES.map(([k, v]) => <li key={k} className="flex flex-col gap-1"><Outcome o={k} /><span className="pl-4 text-[12.5px] text-ink3">{v}</span></li>)}</ul>
          </Panel>
          <details className="group rounded-[2px] border border-white/10">
            <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-[13px] text-ink2 hover:text-ink">Technical details <span className="mono text-[11px] text-ink3 group-open:hidden">show ↓</span><span className="mono hidden text-[11px] text-ink3 group-open:inline">hide ↑</span></summary>
            <div className="border-t border-white/10 px-5 py-4">
              <dl>
                <Row k="sealing key (X25519)" v={a.sealingPublicKey} />
                <Row k="verdict signer" v={a.signer} />
                <Row k="chain" v={String(a.chainId)} />
                <Row k="USDG" v={s.cfg?.usdg ?? null} />
                <Row k="version" v={a.version} />
              </dl>
              <p className="mt-4 text-[12.5px] leading-[1.7] text-ink3">Verdicts are EIP-712: domain &quot;Bounty Escrow Arbiter&quot; v1 on chain {a.chainId} at the escrow, type Verdict(bytes32 deal, uint32 attempt, bytes32 terms, address payee, uint8 outcome, bytes32 exploit). The escrow recovers the signer before it pays.</p>
            </div>
          </details>
        </div>
      )}
    </>
  );
}
