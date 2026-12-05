// The arbiter: the only party besides the requester and the approved worker that can open a task.
// It opens the sealed terms and the sealed exploit, checks that the escrow deal commits to exactly these terms,
// runs the exploit twice on fresh chains, signs a verdict, seals the run details to the requester, and on a
// true verdict sends the release itself when it holds gas (anyone else can send the same signed release).
//
// Mode "local" means this process runs on an ordinary server: the operator of that server could read tasks.
// Mode "tdx" is reserved for the same code inside an attested enclave; it is reported, never assumed.

import fs from "node:fs";
import path from "node:path";
import { ethers } from "ethers";
import { keyFromSeed, openJSON, open, sealJSON, hex, unhex } from "../core/sealing.mjs";
import { checkTerms, commitment } from "../core/terms.mjs";
import { OUTCOMES, domainOf, dealId, exploitHash, signVerdict } from "../core/verdict.mjs";
import { check } from "../runner/index.mjs";

const ESCROW_ABI = [
  "function deals(bytes32) view returns (address payer, uint40 expiry, uint8 state, address payee, uint96 amount, bytes32 terms)",
  "function arbiter() view returns (address)",
  "function release(bytes32 id, uint32 attempt, bytes32 exploit, bytes signature)"
];
const DEC = new TextDecoder();

export async function loadKeys(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const f = path.join(dir, "keys.json");
  if (!fs.existsSync(f)) {
    const seed = hex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
    const signer = ethers.Wallet.createRandom().privateKey;
    fs.writeFileSync(f, JSON.stringify({ seed, signer, createdAt: new Date().toISOString() }), { mode: 0o600 });
  }
  const k = JSON.parse(fs.readFileSync(f, "utf8"));
  return { box: await keyFromSeed(unhex(k.seed)), wallet: new ethers.Wallet(k.signer) };
}

export function createArbiter({ keys, mode = "local", chainId = 4663, escrow, provider = null, relay = false, log = () => {} }) {
  const wallet = provider ? keys.wallet.connect(provider) : keys.wallet;
  const esc = escrow && provider ? new ethers.Contract(escrow, ESCROW_ABI, wallet) : null;
  const domain = escrow ? domainOf(chainId, escrow) : null;
  let queue = Promise.resolve();
  const sent = new Map(); // deal -> release tx hash, so a retry never sends twice

  const info = () => ({ mode, version: "0.1.0", sealingPublicKey: keys.box.publicKey, signer: wallet.address, chainId, escrow: escrow || null, chain: esc ? "on" : "off" });

  async function readDeal(taskId) {
    if (!esc) return null;
    const d = await esc.deals(dealId(taskId));
    return { payer: d.payer, expiry: Number(d.expiry), state: Number(d.state), payee: d.payee, amount: d.amount.toString(), terms: d.terms };
  }

  async function release(taskId, attempt, exHash, signature) {
    const id = dealId(taskId);
    if (sent.has(id)) return { tx: sent.get(id), already: true };
    if (!esc || !relay) return { tx: null, reason: "relay off: anyone can send the signed release" };
    const d = await readDeal(taskId);
    if (d.state === 2) return { tx: null, already: true, reason: "already released" };
    if (d.state !== 1) return { tx: null, reason: "deal is not locked" };
    const tx = await esc.release(id, attempt, exHash, signature);
    sent.set(id, tx.hash);
    const rc = await tx.wait();
    if (rc.status !== 1) { sent.delete(id); throw new Error("release reverted"); }
    return { tx: tx.hash };
  }

  /** One attempt. Inputs are boxes the arbiter alone (plus requester/worker) can open. */
  async function judge({ taskId, attempt, termsBox, exploitBox, requesterKey, payee }) {
    if (!/^[0-9a-f]{16}$/.test(taskId || "")) throw Object.assign(new Error("bad task id"), { status: 400 });
    if (!(Number.isInteger(attempt) && attempt >= 1 && attempt <= 1_000_000)) throw Object.assign(new Error("bad attempt"), { status: 400 });
    if (!ethers.isAddress(payee)) throw Object.assign(new Error("bad payee"), { status: 400 });
    const terms = await openJSON(keys.box, `task-terms:${taskId}`, termsBox);
    const exploit = DEC.decode(await open(keys.box, `exploit:${taskId}:${attempt}`, exploitBox));
    const termsErr = checkTerms(terms);
    const commit = commitment(terms);
    const exHash = exploitHash(exploit);

    // The escrow must hold this exact task, for this payee, with these terms
    const deal = await readDeal(taskId);
    if (deal) {
      if (deal.state !== 1 && deal.state !== 2) throw Object.assign(new Error("no locked deal for this task on chain"), { status: 409 });
      if (deal.terms.toLowerCase() !== commit.toLowerCase()) throw Object.assign(new Error("the escrow deal commits to different terms"), { status: 409 });
      if (deal.payee.toLowerCase() !== payee.toLowerCase()) throw Object.assign(new Error("the escrow deal pays a different worker"), { status: 409 });
    }

    const t0 = Date.now();
    const r = termsErr ? { outcome: "invalid-task", reason: termsErr, runs: [] } : await check(terms, exploit);
    const outcome = r.outcome;
    const v = { deal: dealId(taskId), attempt, terms: commit, payee: ethers.getAddress(payee), outcome: OUTCOMES.indexOf(outcome), exploit: exHash };
    const signature = domain ? await signVerdict(keys.wallet, domain, v) : null;
    const details = { outcome, reason: r.reason || null, errors: r.errors || null, runs: (r.runs || []).map((x) => ({ outcome: x.outcome, before: x.before, after: x.after, reverted: x.reverted, gasUsed: x.gasUsed, attacker: x.attacker, target: x.target, reason: x.reason, error: x.error })), ms: Date.now() - t0 };
    const detailsBox = requesterKey ? await sealJSON(requesterKey, `verdict:${taskId}:${attempt}`, details) : null;
    let payout = null;
    if (outcome === "condition-true" && signature) {
      try { payout = await release(taskId, attempt, exHash, signature); } catch (e) { payout = { tx: null, error: e.shortMessage || e.message }; }
    }
    log(`task ${taskId} attempt ${attempt}: ${outcome} in ${details.ms} ms${payout?.tx ? " paid " + payout.tx : ""}`);
    return { verdict: { ...v, outcomeName: outcome, signature, domain }, detailsBox, payout, onChain: !!deal };
  }

  const serial = (fn) => (arg) => { const p = queue.then(() => fn(arg)); queue = p.catch(() => {}); return p; };
  return { info, judge: serial(judge), release: serial(({ taskId, attempt, exploit, signature }) => release(taskId, attempt, exploit, signature)), readDeal };
}
