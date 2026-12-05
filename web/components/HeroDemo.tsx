"use client";
// The live engine in the hero: an editable contract, a hold-to-seal control and the box the server would get.
// Sealing runs the engine's own core/sealing.mjs in this tab; nothing is uploaded.
import { useCallback, useEffect, useRef, useState } from "react";
import { seal, newKey, type Box } from "../../core/sealing.mjs";
import { DEMO } from "@/lib/content";
import { short } from "@/lib/run";
import { motion } from "@/lib/motion";
import { Scramble } from "./motion/primitives";
import { Crosshair, Hash } from "./ui/Bits";

export const START = `contract TipJar {
    mapping(address => uint256) public credit;
    function put() external payable {
        credit[msg.sender] += msg.value;
    }
    function take() external {
        uint256 a = credit[msg.sender];
        (bool ok, ) = msg.sender.call{value: a}("");
        require(ok, "send");
        credit[msg.sender] = 0;
    }
}`;

export const KEYS: Record<string, string> = {
  v: "format version of the box",
  to: "recipient's public key: who can open it",
  epk: "one-time X25519 key for this box; HKDF-SHA256 turns the shared secret into the AES key",
  iv: "random 12-byte IV for AES-256-GCM",
  ct: "ciphertext + GCM tag; the context is bound in as additional data"
};

const sha256 = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
export type Sealed = { box: Box; hash: string; ms: number; bytes: number; k: number; fresh: boolean };

/** Holds the source and the last seal. The first seal happens on load, quietly; later ones scramble in. */
export function useSealer() {
  const [src, setSrc] = useState(START);
  const [to, setTo] = useState<string | null>(null);
  const [res, setRes] = useState<Sealed | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/arbiter").then((r) => (r.ok ? r.json() : null)).catch(() => null).then(async (j) => {
      if (!alive) return;
      if (j?.sealingPublicKey) setTo(j.sealingPublicKey);
      else { try { const k = await newKey(); if (alive) setTo(k.publicKey); } catch { if (alive) setErr("This browser has no X25519 in WebCrypto yet. Chrome 133+, Safari 17+ and Firefox 130+ have it."); } }
    });
    return () => { alive = false; };
  }, []);
  const run = useCallback(async (fresh: boolean) => {
    if (!to || !src.trim()) return;
    try {
      const t0 = performance.now();
      const box = await seal(to, DEMO.context, src);
      setRes({ box, hash: await sha256(src), ms: performance.now() - t0, bytes: JSON.stringify(box).length, k: Date.now(), fresh });
      setErr("");
    } catch (e) { setErr((e as Error).message); }
  }, [to, src]);
  useEffect(() => { if (to && !res) run(false); }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  return { src, setSrc, to, res, err, run };
}

const Dots = () => <span className="flex gap-1" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} className="block h-[3px] w-[3px] rounded-full bg-white/35" />)}</span>;

const LH = 18; // 12px × 1.5
const VULN = /\.call\{value:/;

/**
 * The plain source, editable; about ten lines show, the rest scrolls inside. A 1px scan line passes down the code
 * every ~6 s (once on phones, never with reduced motion). When it reaches the re-entry line (an external call
 * before the balance is zeroed), that line is marked in signal red; after a seal the mark turns to "sealed".
 */
export function EditorCard({ src, setSrc, rows = 10, sealedK = 0, movable = false }: { src: string; setSrc: (s: string) => void; rows?: number; sealedK?: number; movable?: boolean }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [dropErr, setDropErr] = useState("");
  // drop a .sol (or any text) file onto the card to load it
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) { const t = e.dataTransfer.getData("text/plain"); if (t) setSrc(t.slice(0, 24_000)); return; }
    if (f.size > 24_000) { setDropErr("file over 24 kb"); setTimeout(() => setDropErr(""), 2400); return; }
    f.text().then((t) => { setSrc(t.replace(/\r\n/g, "\n")); setDropErr(""); }).catch(() => setDropErr("could not read the file"));
  };
  // drag the card by its header, kept inside the hero; CSS translate, so the shell's per-frame tilt stays separate
  const grab = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!movable || e.pointerType !== "mouse" || e.button !== 0) return;
    const el = card.current?.closest<HTMLElement>(".h-card"), hero = el?.closest<HTMLElement>("[data-hero]");
    if (!el || !hero) return;
    e.preventDefault();
    const [tx = 0, ty = 0] = (el.style.translate || "").split(" ").map((v) => parseFloat(v) || 0);
    const sx = e.clientX, sy = e.clientY, r0 = el.getBoundingClientRect(), hr = hero.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const dx = Math.min(Math.max(ev.clientX - sx, hr.left + 8 - r0.left), hr.right - 8 - r0.right);
      const dy = Math.min(Math.max(ev.clientY - sy, hr.top + 80 - r0.top), hr.bottom - 64 - r0.bottom);
      el.style.translate = `${tx + dx}px ${ty + dy}px`;
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.style.cursor = ""; };
    document.body.style.cursor = "grabbing";
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const wrap = useRef<HTMLDivElement>(null);
  const scan = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [found, setFound] = useState(false);
  const [sealed, setSealed] = useState(false);
  const lines = src.split("\n");
  const vuln = lines.findIndex((l) => VULN.test(l));
  useEffect(() => { setSealed(false); }, [src]);
  useEffect(() => { if (sealedK > 0) setSealed(true); }, [sealedK]);
  useEffect(() => {
    if (vuln < 0) { setFound(false); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setFound(true); return; }
    const once = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
    const timers: number[] = [];
    const run = () => {
      const el = scan.current, w = wrap.current, t = ta.current;
      if (!el || !w || !t) return;
      const H = w.clientHeight;
      el.animate([{ transform: "translate3d(0,0,0)", opacity: 0 }, { opacity: 1, offset: 0.04 }, { opacity: 1, offset: 0.96 }, { transform: `translate3d(0,${H}px,0)`, opacity: 0 }], { duration: 1700, easing: "linear" });
      const y = vuln * LH - t.scrollTop;
      if (y >= 0 && y < H) timers.push(window.setTimeout(() => setFound(true), (1700 * y) / H));
    };
    timers.push(window.setTimeout(run, 900));
    const iv = once ? 0 : window.setInterval(run, 6000);
    return () => { timers.forEach(clearTimeout); clearInterval(iv); };
  }, [vuln]);
  const y = vuln * LH - scroll;
  const show = found && vuln >= 0 && y > -LH && y < rows * LH;
  return (
    <div ref={card} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
      className={`plain-card reg pointer-events-auto px-4 pb-3 pt-3 transition-[border-color] duration-200 ${over ? "!border-white/50" : ""}`}>
      <div onPointerDown={grab} title={movable ? "Drag to move. Drop a .sol file anywhere on the card to load it." : "Drop a .sol file on the card to load it."}
        className={`mb-2 flex items-center justify-between gap-3 ${movable ? "md:cursor-grab md:active:cursor-grabbing" : ""}`}>
        <label htmlFor="hero-src" className="mono whitespace-nowrap text-[10px] uppercase tracking-[0.14em] text-ink3">your code · your browser</label>
        <span className="mono whitespace-nowrap text-[9.5px] text-ink3">{dropErr || (over ? "drop to load" : `${new TextEncoder().encode(src).length} b · drop .sol`)}</span>
      </div>
      <Crosshair className="-mx-4"><div ref={wrap} className="relative overflow-hidden px-4">
        {show && (
          <div className={`pointer-events-none absolute inset-x-0 z-[1] border-l-2 transition-colors duration-300 ${sealed ? "border-[#f4f6f9] bg-white/[0.05]" : "border-signal/70 bg-signal/[0.08]"}`} style={{ top: y, height: LH }} aria-hidden="true">
            <span key={String(sealed)} className={`mono wipe absolute right-2 top-1/2 -translate-y-1/2 bg-[#0e0f12] px-1.5 text-[9.5px] ${sealed ? "text-ink" : "text-signal/85"}`}>{sealed ? "sealed" : "re-entry · found"}</span>
          </div>
        )}
        <div ref={scan} className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/40 opacity-0" aria-hidden="true" />
        <textarea ref={ta} id="hero-src" value={src} onChange={(e) => setSrc(e.target.value)} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} spellCheck={false} rows={rows}
          onFocus={() => { motion.editing = true; }} onBlur={() => { motion.editing = false; }}
          aria-describedby={show ? "hero-finding" : undefined}
          className="code-edit relative block w-full resize-none overflow-auto bg-transparent outline-none" />
        {show && <span id="hero-finding" className="sr-only">{sealed ? "The contract is sealed." : `Line ${vuln + 1}: re-entry found, an external call before the balance is set to zero.`}</span>}
      </div></Crosshair>
    </div>
  );
}

/** The box the server receives. Keys explain themselves in the footer; the footer otherwise shows the seal facts. */
export function SealedBoxCard({ res, err }: { res: Sealed | null; err: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const entries = res ? Object.entries(res.box as unknown as Record<string, string | number>) : [];
  const val = (k: string, v: string | number) => {
    const s = JSON.stringify(v);
    return k === "ct" ? s.slice(0, 74) + "…\"" : k === "to" || k === "epk" ? `"${short(String(v), 10, 6)}"` : s;
  };
  return (
    <div className="relative">
      <div className="glass-dark reg pointer-events-auto px-4 pb-0 pt-3">
        <div className="mb-2 flex items-center justify-between gap-6">
          <span className="mono whitespace-nowrap text-[10px] uppercase tracking-[0.12em] text-ink3">what our server sees</span>
          {res && <span className="mono shrink-0 text-[9.5px] text-ink3">{res.bytes} b</span>}
        </div>
        <pre className="box-code" aria-label="Sealed box">
          {res ? <>{"{"}{entries.map(([k, v], i) => (
            <span key={k} className="block pl-3">
              <button type="button" onPointerEnter={() => setHover(k)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(k)} onBlur={() => setHover(null)}
                className={`rounded-[2px] transition-colors duration-300 ${hover === k ? "bg-white/15 text-white" : ""}`}>&quot;{k}&quot;</button>: {res.fresh ? <Scramble key={res.k + k} text={val(k, v)} /> : val(k, v)}{i < entries.length - 1 ? "," : ""}
            </span>
          ))}{"}"}</> : (err || "sealing…")}
        </pre>
        <div className="mono -mx-4 mt-2 min-h-[34px] border-t border-white/10 px-4 py-2 text-[10px] leading-[1.45] text-ink2" aria-live="polite">
          <span className="block">
            {hover ? <><span className="text-white">{hover}</span> · {KEYS[hover]}</>
              : res ? <>sha-256 <Hash v={res.hash}>{short(res.hash, 6, 4)}</Hash> · {res.ms.toFixed(1)} ms · nothing uploaded</> : ""}
          </span>
        </div>
      </div>
    </div>
  );
}

const HOLD_MS = 650;
/**
 * Press and hold: the shell seals and a thin ring fills. Release with the ring full and the contract is sealed.
 * Touch screens and keyboard: a tap or Enter seals at once.
 */
export function HoldToSeal({ onSeal, disabled, className = "" }: { onSeal: () => void; disabled?: boolean; className?: string }) {
  const [p, setP] = useState(0);
  const [state, setState] = useState<"idle" | "hold" | "ready" | "done">("idle");
  const t0 = useRef(0), raf = useRef(0), touch = useRef(false);
  const stop = () => { cancelAnimationFrame(raf.current); motion.hold = false; };
  const down = (e: React.PointerEvent) => {
    if (disabled) return;
    touch.current = e.pointerType !== "mouse";
    if (touch.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; // tap seals on up
    motion.hold = true; t0.current = performance.now(); setState("hold");
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0.current) / HOLD_MS);
      setP(k);
      if (k < 1) raf.current = requestAnimationFrame(tick); else setState("ready");
    };
    raf.current = requestAnimationFrame(tick);
  };
  const up = () => {
    stop();
    if (disabled) return;
    const instant = touch.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (instant || state === "ready") { onSeal(); setState("done"); setTimeout(() => setState("idle"), 1600); }
    else setState("idle");
    setP(0);
  };
  const C = 2 * Math.PI * 9;
  const label = state === "hold" ? "keep holding" : state === "ready" ? "release to seal" : state === "done" ? "sealed" : "hold to seal";
  return (
    <button type="button" disabled={disabled} onPointerDown={down} onPointerUp={up} onPointerLeave={() => { if (state === "hold" || state === "ready") { stop(); setState("idle"); setP(0); } }}
      onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); onSeal(); setState("done"); setTimeout(() => setState("idle"), 1600); } }}
      aria-label="Seal the contract. Hold, then release; or press Enter."
      className={`mono inline-flex select-none items-center gap-2.5 text-[10px] uppercase tracking-[0.22em] text-white/70 transition-colors hover:text-white disabled:opacity-40 ${className}`}>
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" className="-rotate-90">
        <circle cx="11" cy="11" r="9" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        <circle cx="11" cy="11" r="9" fill="none" stroke="#f4f6f9" strokeWidth="1.2" strokeDasharray={C} strokeDashoffset={C * (1 - (state === "done" ? 1 : p))} />
      </svg>
      [ {label} ]
    </button>
  );
}
