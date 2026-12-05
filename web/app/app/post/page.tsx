"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { checkCondition, describeCondition, LIMITS } from "../../../../core/terms.mjs";
import { api, msg, ready, useSession } from "@/lib/app/session";
import { Btn, Notice, field, label } from "@/components/app/ui";

// fixtures/reentrancy/Vulnerable.sol: a tip jar with the re-entry bug, used by the engine's own tests
const EXAMPLE = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

contract TipJar {
    mapping(address => uint256) public credit;
    function put() external payable { credit[msg.sender] += msg.value; }
    function take() external {
        uint256 a = credit[msg.sender];
        require(a > 0, "empty");
        (bool ok, ) = msg.sender.call{value: a}("");
        require(ok, "send");
        credit[msg.sender] = 0;
    }
}

contract Scenario {
    TipJar public immutable jar;
    constructor() payable { jar = new TipJar(); jar.put{value: msg.value}(); }
    function target() external view returns (address) { return address(jar); }
}`;


/** Contracts in the pasted file that can be deployed with no constructor values. */
function deployable(src: string): string[] {
  const out: string[] = [];
  const re = /^\s*(abstract\s+)?contract\s+(\w+)[^{]*\{/gm;
  const marks = [...src.matchAll(re)];
  marks.forEach((m, i) => {
    if (m[1] || m[2] === "Scenario") return;
    const body = src.slice(m.index!, marks[i + 1]?.index ?? src.length);
    const ctor = /constructor\s*\(([^)]*)\)/.exec(body);
    if (ctor && ctor[1].trim()) return;
    out.push(m[2]);
  });
  return out;
}
/** The setup the checker needs: deploy the contract, hand it the test ETH, point at it. */
const scenarioFor = (name: string) => `

// added by Inquest: deploys ${name} and gives it the test ETH
contract Scenario {
    ${name} public immutable t;
    constructor() payable {
        t = new ${name}();
        if (msg.value > 0) { (bool ok, ) = address(t).call{value: msg.value}(""); ok; }
    }
    function target() external view returns (address) { return address(t); }
}
`;

type Tpl = "funds-leave" | "role-taken" | "invariant";
interface Arb { mode: string; sealingPublicKey: string; signer: string }

function Choice({ on, onClick, title, line, glyph }: { on: boolean; onClick: () => void; title: string; line: string; glyph: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`group flex flex-col items-start gap-4 rounded-[2px] border p-6 text-left transition-colors ${on ? "border-white/70 bg-white/[0.06]" : "border-white/12 hover:border-white/35 hover:bg-white/[0.03]"}`}>
      <span className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${on ? "border-white bg-white text-[#08090b]" : "border-white/25 text-ink2"}`}>{glyph}</span>
      <span><span className="block text-[17px] font-medium text-ink">{title}</span><span className="mt-1 block text-[13.5px] leading-[1.55] text-ink2">{line}</span></span>
    </button>
  );
}
const G = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
function More({ open, toggle, children }: { open: boolean; toggle: () => void; children: React.ReactNode }) {
  return (
    <div className="mt-6">
      <button type="button" onClick={toggle} className="chip-btn" aria-expanded={open}>{open ? "Hide options ↑" : "More options ↓"}</button>
      {open && <div className="mt-4 rounded-[2px] border border-white/10 p-5">{children}</div>}
    </div>
  );
}

export default function PostPage() {
  const router = useRouter();
  const s = useSession();
  const [arb, setArb] = useState<Arb | null>(null);
  const [summary, setSummary] = useState("");
  const [source, setSource] = useState("");
  const [tpl, setTpl] = useState<Tpl>("funds-leave");
  const [asset, setAsset] = useState({ kind: "eth", address: "", view: "token()" });
  const [view, setView] = useState("owner()");
  const [inv, setInv] = useState({ left: "totalAssets()", op: ">=", right: "totalShares()" });
  const [scenarioEth, setScenarioEth] = useState("10");
  const [bounty, setBounty] = useState("10");
  const [attempts, setAttempts] = useState(3);
  const [hours, setHours] = useState(72);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => { api<Arb>("GET", "/api/arbiter").then(setArb).catch(() => setArb(null)); }, []);

  const condition = useMemo(() => {
    if (tpl === "funds-leave") return { template: tpl, asset: asset.kind === "erc20" ? { kind: "erc20", address: asset.address } : asset.kind === "erc20-getter" ? { kind: "erc20-getter", view: asset.view } : { kind: asset.kind } };
    if (tpl === "role-taken") return { template: tpl, view };
    return { template: tpl, ...inv };
  }, [tpl, asset, view, inv]);
  const condErr = checkCondition(condition);
  const has = /\bcontract\s+Scenario\b/.test(source);
  const names = has ? [] : deployable(source);
  const chosen = names.includes(pick) ? pick : names[names.length - 1] || "";
  const fullSource = has || !chosen ? source : source.trimEnd() + scenarioFor(chosen);
  const cap = s.cfg?.maxBountyUsdg ?? 1000;
  const b = Number(bounty);
  const fee = s.cfg?.feeBps != null && b > 0 ? (b * s.cfg.feeBps) / 10_000 : null;

  const problems = [
    summary.trim().length < LIMITS.summaryMin && "Give it a short name.",
    summary.length > LIMITS.summaryMax && "The name is too long.",
    !/\bcontract\s+Scenario\b/.test(fullSource) && "Paste a contract that can be deployed without constructor values.",
    condErr,
    !(b >= 0.01 && b <= cap && /^\d+(\.\d{1,6})?$/.test(bounty)) && `Pick a reward from 0.01 to ${cap} USDG.`,
    !arb && "The checker is not reachable right now. Try again in a minute."
  ].filter(Boolean) as string[];

  const submit = async () => {
    setErr(""); setBusy(true);
    try {
      const c = await ready();
      const t = await c.post({ source: fullSource, condition, scenarioEth, bountyUsdg: bounty, maxAttempts: attempts, deadlineHours: hours, summary: summary.trim() });
      router.push(`/app/task?id=${t.id}`);
    } catch (e) { setErr(msg(e)); setBusy(false); }
  };

  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<"example" | "own" | null>(null);
  const [more, setMore] = useState(false);
  const loadExample = () => { setMode("example"); setSource(EXAMPLE); setSummary("Exploit check: a small contract that holds ETH deposits"); setTpl("funds-leave"); setAsset({ ...asset, kind: "eth" }); };
  const okContract = /\bcontract\s+Scenario\b/.test(fullSource) && summary.trim().length >= LIMITS.summaryMin && summary.length <= LIMITS.summaryMax;
  const okBroken = !condErr;
  const STEPS = ["Contract", "What counts as broken", "Reward"];
  const total = b > 0 ? (b + (fee ?? 0)).toFixed(2) : "—";

  return (
    <div className="mx-auto max-w-[760px] py-4">
      {/* progress */}
      <ol className="grid grid-cols-3 gap-3" aria-label="Steps">
        {STEPS.map((n, i) => (
          <li key={n}>
            <button type="button" disabled={i > step} onClick={() => setStep(i)} className="w-full text-left disabled:cursor-default">
              <span className={`block h-[2px] transition-colors duration-500 ${i <= step ? "bg-white" : "bg-white/15"}`} />
              <span className={`mono mt-2 block text-[11px] ${i === step ? "text-ink" : "text-ink3"}`}>{i + 1} · {n}</span>
            </button>
          </li>
        ))}
      </ol>

      <div key={step} className="mt-10 animate-[recordin_.45s_cubic-bezier(0.16,1,0.3,1)]">
        {step === 0 && (<>
          <h1 className="text-[clamp(26px,3.4vw,36px)] font-medium leading-[1.15] tracking-[-0.01em] text-ink">Which contract should the hunters attack?</h1>
          <p className="mt-3 text-[15px] text-ink2">Your code is encrypted before it leaves this page.</p>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Choice on={mode === "example"} onClick={loadExample} title="Try the example" line="A tiny tip jar with a hidden bug. Best for a first run." glyph={G("M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z")} />
            <Choice on={mode === "own"} onClick={() => { setMode("own"); if (mode === "example") { setSource(""); setSummary(""); } }} title="Use my own contract" line="Paste one Solidity file." glyph={G("M8 6l-6 6 6 6M16 6l6 6-6 6")} />
          </div>
          {mode && (
            <div className="mt-8 space-y-5">
              <div>
                <label className={label} htmlFor="sum">a short public name</label>
                <input id="sum" className={field} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Exploit check: a vault with deposits" maxLength={LIMITS.summaryMax} />
                <p className="mt-2 text-[12.5px] text-ink3">Everyone sees this line. Don&apos;t name your project.</p>
              </div>
              <div>
                <label className={label} htmlFor="src">{mode === "example" ? "the example code" : "your contract"}</label>
                <textarea id="src" className={`${field} codeblock resize-y ${mode === "example" ? "min-h-[180px]" : "min-h-[280px]"}`} value={source} onChange={(e) => setSource(e.target.value)} spellCheck={false}
                  placeholder={"pragma solidity 0.8.24;\n\ncontract MyVault {\n    ...\n}"} />
                {mode === "own" && source.trim().length > 20 && (has ? <p className="mt-2 text-[12.5px] text-ink3">Using your own Scenario setup.</p>
                  : names.length ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-ink2">
                      <span className="text-paid">✓</span> Hunters attack
                      {names.length > 1 ? <select aria-label="Contract to attack" className={`${field} !w-auto !py-1.5`} value={chosen} onChange={(e) => setPick(e.target.value)}>{names.map((n) => <option key={n}>{n}</option>)}</select> : <span className="mono text-ink">{chosen}</span>}
                      <span className="text-ink3">We set it up for you.</span>
                    </div>)
                  : <p className="mt-2 text-[12.5px] text-ink3">No contract we can deploy on our own (it needs constructor values). Add a <span className="mono text-ink2">contract Scenario</span> that deploys it, like the example does.</p>)}
              </div>
            </div>
          )}
          <div className="mt-10 flex justify-end"><Btn disabled={!okContract} onClick={() => setStep(1)}>Next →</Btn></div>
        </>)}

        {step === 1 && (<>
          <h1 className="text-[clamp(26px,3.4vw,36px)] font-medium leading-[1.15] tracking-[-0.01em] text-ink">What would count as broken?</h1>
          <p className="mt-3 text-[15px] text-ink2">The hunter is paid only if this really happens. Checked twice, automatically.</p>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Choice on={tpl === "funds-leave"} onClick={() => setTpl("funds-leave")} title="Money is taken" line="The attacker walks away with funds." glyph={G("M12 2v20M17 6H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6")} />
            <Choice on={tpl === "role-taken"} onClick={() => setTpl("role-taken")} title="Control is taken" line="The attacker becomes the owner." glyph={G("M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z")} />
            <Choice on={tpl === "invariant"} onClick={() => setTpl("invariant")} title="A rule breaks" line="Two numbers that must match stop matching." glyph={G("M4 9h16M4 15h16M14 4l-4 16")} />
          </div>
          <More open={more} toggle={() => setMore(!more)}>
            {tpl === "funds-leave" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div><label className={label} htmlFor="ak">which money</label>
                  <select id="ak" className={field} value={asset.kind} onChange={(e) => setAsset({ ...asset, kind: e.target.value })}>
                    <option value="eth">ETH</option><option value="self">the contract&apos;s own token</option><option value="erc20">a token at an address</option><option value="erc20-getter">a token read from a view</option>
                  </select></div>
                {asset.kind === "erc20" && <div><label className={label} htmlFor="aa">token address</label><input id="aa" className={field} value={asset.address} onChange={(e) => setAsset({ ...asset, address: e.target.value })} placeholder="0x…" /></div>}
                {asset.kind === "erc20-getter" && <div><label className={label} htmlFor="av">view on the target</label><input id="av" className={field} value={asset.view} onChange={(e) => setAsset({ ...asset, view: e.target.value })} /></div>}
              </div>
            )}
            {tpl === "role-taken" && <div className="max-w-[320px]"><label className={label} htmlFor="rv">view that returns the owner</label><input id="rv" className={field} value={view} onChange={(e) => setView(e.target.value)} /></div>}
            {tpl === "invariant" && (
              <div className="grid grid-cols-[1fr_90px_1fr] gap-3">
                <div><label className={label} htmlFor="il">left</label><input id="il" className={field} value={inv.left} onChange={(e) => setInv({ ...inv, left: e.target.value })} /></div>
                <div><label className={label} htmlFor="io">rule</label><select id="io" className={field} value={inv.op} onChange={(e) => setInv({ ...inv, op: e.target.value })}><option>{">="}</option><option>{"<="}</option><option>{"=="}</option></select></div>
                <div><label className={label} htmlFor="ir">right</label><input id="ir" className={field} value={inv.right} onChange={(e) => setInv({ ...inv, right: e.target.value })} /></div>
              </div>
            )}
            <p className="mono mt-4 text-[12px] text-ink2">{condErr ? condErr : <>broken when {describeCondition(condition)}</>}</p>
          </More>
          <div className="mt-10 flex justify-between"><Btn kind="ghost" onClick={() => setStep(0)}>← Back</Btn><Btn disabled={!okBroken} onClick={() => { setMore(false); setStep(2); }}>Next →</Btn></div>
        </>)}

        {step === 2 && (<>
          <h1 className="text-[clamp(26px,3.4vw,36px)] font-medium leading-[1.15] tracking-[-0.01em] text-ink">How much for a proven bug?</h1>
          <p className="mt-3 text-[15px] text-ink2">Nobody breaks it? You get it all back. The escrow holds it, not us.</p>
          <div className="mt-8 flex items-baseline gap-3 border-b border-white/15 pb-3">
            <input aria-label="Reward in USDG" className="w-full bg-transparent text-[clamp(44px,7vw,72px)] font-medium tracking-[-0.02em] text-ink outline-none" value={bounty} onChange={(e) => setBounty(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
            <span className="mono text-[14px] text-ink2">USDG</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {[5, 10, 25, 50, 100].filter((x) => x <= cap).map((x) => <button key={x} type="button" onClick={() => setBounty(String(x))} className={`chip-btn ${Number(bounty) === x ? "!border-white !bg-white !text-[#08090b]" : ""}`}>{x}</button>)}
          </div>
          <p className="mono mt-5 text-[12.5px] text-ink2">+ 0.5% fee · you lock {total} USDG after a hunter asks</p>
          <More open={more} toggle={() => setMore(!more)}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div><label className={label} htmlFor="at">tries for the hunter</label><input id="at" type="number" min={1} max={LIMITS.maxAttempts} className={field} value={attempts} onChange={(e) => setAttempts(Math.max(1, Math.min(LIMITS.maxAttempts, Number(e.target.value) || 1)))} /></div>
              <div><label className={label} htmlFor="h">hours to break it</label><input id="h" type="number" min={LIMITS.minHours} max={LIMITS.maxHours} className={field} value={hours} onChange={(e) => setHours(Math.max(LIMITS.minHours, Math.min(LIMITS.maxHours, Number(e.target.value) || LIMITS.minHours)))} /></div>
              <div><label className={label} htmlFor="eth">test ETH in the setup</label><input id="eth" className={field} value={scenarioEth} onChange={(e) => setScenarioEth(e.target.value)} inputMode="decimal" /></div>
            </div>
          </More>
          {problems.length > 0 && <ul className="mt-6 space-y-1">{problems.map((p) => <li key={p} className="text-[12.5px] text-ink3">· {p}</li>)}</ul>}
          {err && <div className="mt-4"><Notice kind="error">{err}</Notice></div>}
          <div className="mt-10 flex items-center justify-between gap-4">
            <Btn kind="ghost" onClick={() => setStep(1)}>← Back</Btn>
            <div className="text-right">
              <Btn kind="white" onClick={submit} disabled={busy || problems.length > 0}>{busy ? "Check your wallet…" : "Post the bounty"}</Btn>
              <p className="mt-2 text-[12px] text-ink3">Free. Your wallet asks for 2 signatures, no payment.</p>
            </div>
          </div>
        </>)}
      </div>
    </div>
  );
}
