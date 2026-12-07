// Client for requesters and worker agents. Seals and opens locally; the server only ever sees boxes.
//
//   const c = await Client.connect({ base, wallet })   // signs in (SIWE) and derives the sealing key
//   requester: c.post({ source, condition, bountyUsdg, ... }) → c.approve(id, worker) → c.lock(id) → c.task(id)
//   worker:    c.open() → c.request(id) → c.terms(id) → c.submit(id, exploitSource)

import { ethers } from "ethers";
import { keyFromSignature, sealingMessage, sealJSON, seal, openJSON } from "../core/sealing.mjs";
import { makeTerms, commitment, describeCondition } from "../core/terms.mjs";

export class Client {
  constructor(base, wallet) { this.base = base.replace(/\/$/, ""); this.wallet = wallet; this.cookie = ""; }

  static async connect({ base, wallet }) {
    const c = new Client(base, wallet);
    await c.signIn();
    return c;
  }

  async api(method, p, body) {
    const r = await fetch(this.base + p, { method, headers: { "content-type": "application/json", cookie: this.cookie, origin: this.base }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
    return j;
  }

  async signIn() {
    const n = await this.api("GET", "/api/auth/nonce");
    const cfg = await this.api("GET", "/api/config");
    const message = `${n.domain} wants you to sign in with your Ethereum account:\n${this.wallet.address}\n\n${n.statement}\n\nURI: ${n.uri}\nVersion: 1\nChain ID: ${n.chainId}\nNonce: ${n.nonce}\nIssued At: ${new Date().toISOString()}`;
    await this.api("POST", "/api/auth/verify", { message, signature: await this.wallet.signMessage(message) });
    this.key = await keyFromSignature(await this.wallet.signMessage(sealingMessage(cfg.brand, new URL(this.base).host, this.wallet.address)));
    this.cfg = cfg;
    return this;
  }

  // read uncached: ethers keeps a short cache that can hand out a used nonce right after a mined tx
  async nonce() { return Number(await this.wallet.provider.send("eth_getTransactionCount", [this.wallet.address, "pending"])); }

  arbiter() { return this.api("GET", "/api/arbiter"); }
  task(id) { return this.api("GET", `/api/tasks/${id}`); }
  open() { return this.api("GET", "/api/tasks?view=open").then((r) => r.tasks); }
  mine() { return this.api("GET", "/api/tasks?view=mine").then((r) => r.tasks); }
  work() { return this.api("GET", "/api/tasks?view=work").then((r) => r.tasks); }

  // ----- requester -----
  async post({ source, condition, scenarioEth = "10", bountyUsdg, maxAttempts = 3, deadlineHours = 72, summary }) {
    const arb = await this.arbiter();
    const terms = makeTerms({ source, condition, scenarioEth });
    const id = ethers.hexlify(ethers.randomBytes(8)).slice(2);
    const body = {
      id, commitment: commitment(terms), bountyUsdg: String(bountyUsdg), maxAttempts, deadlineHours,
      summary: summary || `Exploit check: ${describeCondition(condition)}`, requesterKey: this.key.publicKey,
      terms: { arbiter: await sealJSON(arb.sealingPublicKey, `task-terms:${id}`, terms), requester: await sealJSON(this.key.publicKey, `task-terms:${id}`, terms) }
    };
    return (await this.api("POST", "/api/tasks", body)).task;
  }

  async approve(id, worker) {
    const t = await this.task(id);
    const r = (t.requests || []).find((x) => x.worker.toLowerCase() === worker.toLowerCase());
    if (!r) throw new Error("that worker has not asked");
    const terms = await openJSON(this.key, `task-terms:${id}`, t.boxes.terms);
    return this.api("POST", `/api/tasks/${id}/approve`, { worker: r.worker, termsForWorker: await sealJSON(r.workerKey, `task-terms:${id}`, terms) });
  }

  /** Sends approve + lock from the requester's wallet (needs a provider on the wallet), then confirms. */
  async lock(id) {
    const { lock } = await this.api("GET", `/api/tasks/${id}/lock`);
    let last;
    let nonce = await this.nonce();
    for (const tx of lock.txs) { last = await (await this.wallet.sendTransaction({ to: tx.to, data: tx.data, nonce: nonce++ })).wait(); }
    for (let i = 0; ; i++) {
      try { return await this.api("POST", `/api/tasks/${id}/lock/confirm`, { txHash: last.hash }); }
      catch (e) { if (i >= 10 || !/not mined/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 3000)); }
    }
  }

  /** The requester opens what the arbiter saw in each run. */
  async runDetails(id) {
    const t = await this.task(id);
    return Promise.all(t.attempts.filter((a) => a.details).map(async (a) => ({ n: a.n, ...(await openJSON(this.key, `verdict:${id}:${a.n}`, a.details)) })));
  }

  /** Sends the arbiter's signed release from this wallet. Anyone may send it; the bounty still goes to the locked payee. */
  async release(id) {
    const { tx } = await this.api("GET", `/api/tasks/${id}/release`);
    const rc = await (await this.wallet.sendTransaction({ to: tx.to, data: tx.data, nonce: await this.nonce() })).wait();
    return this.api("POST", `/api/tasks/${id}/settle`, { txHash: rc.hash });
  }

  async refund(id) {
    const r = await this.api("POST", `/api/tasks/${id}/refund`, {});
    if (!r.due) return r;
    const rc = await (await this.wallet.sendTransaction({ to: r.tx.to, data: r.tx.data, nonce: await this.nonce() })).wait();
    return this.api("POST", `/api/tasks/${id}/refund`, { txHash: rc.hash });
  }

  // ----- worker -----
  request(id) { return this.api("POST", `/api/tasks/${id}/request`, { workerKey: this.key.publicKey }); }

  async terms(id) {
    const t = await this.task(id);
    if (t.role !== "worker") throw new Error("not approved for this task yet");
    return openJSON(this.key, `task-terms:${id}`, t.boxes.terms);
  }

  // The exploit is sealed to the next attempt number. On a task with many hunters another one can take that number
  // first; the server then says so and the exploit is sealed again to the new number.
  async submit(id, exploitSource) {
    const arb = await this.arbiter();
    for (let i = 0; ; i++) {
      const t = await this.task(id);
      const n = t.task.attemptsUsed + 1;
      try { return await this.api("POST", `/api/tasks/${id}/submit`, { attempt: n, exploitBox: await seal(arb.sealingPublicKey, `exploit:${id}:${n}`, exploitSource) }); }
      catch (e) { if (e.status !== 409 || !/attempt number moved/.test(e.message) || i >= 4) throw e; }
    }
  }

  settle(id, txHash) { return this.api("POST", `/api/tasks/${id}/settle`, txHash ? { txHash } : {}); }
}
