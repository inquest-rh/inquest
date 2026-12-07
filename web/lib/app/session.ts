"use client";
// The app's wallet session. The server keeps a sign-in cookie; the sealing key lives only in this tab's memory
// and is re-derived from one wallet signature when an action needs it (same signature, same key, any device).
import { useSyncExternalStore } from "react";
import { BrowserProvider, type JsonRpcSigner } from "ethers";
import { Client } from "../../../sdk/client.mjs";
import { keyFromSignature, sealingMessage } from "../../../core/sealing.mjs";

export interface Config { brand: string; payout: "escrow" | "manual"; chainId: number; escrow: string | null; usdg: string; maxBountyUsdg: number; feeBps: number | null; chain: "on" | "off"; publicRpcUrl: string | null; explorerUrl: string | null; limits: Record<string, number> }
interface Eip1193 { request(a: { method: string; params?: unknown[] }): Promise<any>; on?(e: string, f: (...a: any[]) => void): void }
declare global { interface Window { ethereum?: Eip1193 } }

type State = { ready: boolean; address: string | null; cfg: Config | null; unlocked: boolean; busy: string; error: string };
let state: State = { ready: false, address: null, cfg: null, unlocked: false, busy: "", error: "" };
let client: Client | null = null;
let signer: JsonRpcSigner | null = null;
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };

export async function api<T = any>(method: string, p: string, body?: unknown): Promise<T> {
  const r = await fetch(p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
  return j as T;
}

let booted = false;
export function boot() {
  if (booted) return; booted = true;
  Promise.all([api<Config>("GET", "/api/config").catch(() => null), api<{ address: string | null }>("GET", "/api/auth/session").catch(() => ({ address: null }))])
    .then(async ([cfg, s]) => {
      set({ ready: true, cfg, address: s.address });
      // signed in earlier with another account than the one the wallet has selected now: drop the old session
      const acc: string[] = await window.ethereum?.request({ method: "eth_accounts" }).catch(() => []) ?? [];
      if (s.address && acc[0] && acc[0].toLowerCase() !== s.address.toLowerCase()) await signOut();
    });
  window.ethereum?.on?.("accountsChanged", (acc: string[]) => {
    client = null; signer = null; set({ unlocked: false });
    if (state.address && acc?.[0]?.toLowerCase() !== state.address.toLowerCase()) void signOut();
  });
}

async function getSigner(pick = false) {
  if (!window.ethereum) throw new Error("No browser wallet found. Install one (MetaMask, Rabby, Coinbase Wallet) and reload.");
  // a fresh sign-in shows the wallet's account picker, so an account connected to this site earlier is not reused silently
  if (pick) await window.ethereum.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] }).catch((e: any) => { if (e?.code === 4001) throw e; });
  await window.ethereum.request({ method: "eth_requestAccounts" });
  signer = await new BrowserProvider(window.ethereum as any).getSigner();
  return signer;
}

/** Sign in with the wallet (SIWE) and unlock the sealing key: two signatures, no transaction. */
export async function connect() {
  set({ busy: "Waiting for your wallet…", error: "" });
  try {
    const s = await getSigner(!state.address);
    client = new Client(location.origin, s);
    if (state.address && state.address.toLowerCase() === s.address.toLowerCase()) await unlockWith(s);
    else { await client.signIn(); }
    set({ address: s.address, unlocked: true, busy: "" });
  } catch (e) { set({ busy: "", error: msg(e) }); }
}

async function unlockWith(s: JsonRpcSigner) {
  const sig = await s.signMessage(sealingMessage(state.cfg?.brand || "Inquest", location.host, s.address));
  client!.key = await keyFromSignature(sig);
  client!.cfg = state.cfg as any;
}

/** The client, signed in and holding the sealing key. Asks the wallet only for what is missing. */
export async function ready(): Promise<Client> {
  if (client?.key && signer && state.address && signer.address.toLowerCase() === state.address.toLowerCase()) return client;
  await connect();
  if (!client?.key) throw new Error(state.error || "Wallet not connected");
  return client;
}

/** Make sure the wallet is on the engine's chain before sending a transaction. */
export async function onChain() {
  const cfg = state.cfg!;
  const eth = window.ethereum!;
  const want = "0x" + cfg.chainId.toString(16);
  if ((await eth.request({ method: "eth_chainId" })) === want) return;
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] }); }
  catch (e: any) {
    if (e?.code !== 4902 || !cfg.publicRpcUrl) throw e;
    await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: want, chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [cfg.publicRpcUrl], ...(cfg.explorerUrl ? { blockExplorerUrls: [cfg.explorerUrl] } : {}) }] });
  }
  signer = await new BrowserProvider(eth as any).getSigner();
  if (client) (client as any).wallet = signer;
}

export async function signOut() {
  await api("POST", "/api/auth/logout").catch(() => {});
  client = null; signer = null; set({ address: null, unlocked: false });
}

export const msg = (e: unknown) => {
  const m = (e as any)?.shortMessage || (e as any)?.info?.error?.message || (e as Error)?.message || String(e);
  return /user (rejected|denied)/i.test(m) ? "You cancelled it in your wallet." : m;
};

export function useSession() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);
}
