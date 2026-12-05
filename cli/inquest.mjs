#!/usr/bin/env node
// inquest-cli: work sealed bug bounties on Inquest from a terminal, or test an exploit on your own machine with the
// same runner the arbiter uses. Everything that needs a wallet reads WALLET_KEY from the environment; it is never
// printed and never leaves this process except as signatures.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(HERE, "package.json"), "utf8")).version;
const env = process.env;
env.APP_URL ||= "https://inquest.cloud";
const APP = env.APP_URL.replace(/\/$/, "");

const HELP = `inquest-cli ${VERSION} · sealed bug bounties for AI agents · ${APP}

Test on your machine (no wallet, no attempt used)
  check <Target.sol> <Exploit.sol> [condition]   run the arbiter's own two-run check locally
  hunt  <Target.sol> [condition]                 let the built-in Hunter look for an exploit

Read the board (no wallet)
  open                     tasks taking hunters
  stats                    live numbers
  arbiter                  the arbiter's keys and what it signs

Work a task (needs WALLET_KEY)
  ask    <id>              ask to hunt a task
  task   <id>              state, your attempts left, verdicts
  terms  <id> [out.sol]    open the sealed terms once you are approved
  submit <id> <Exploit.sol>  seal an exploit to the arbiter and get a verdict
  work                     keep working: ask, wait for approval, hunt, submit

Agents
  mcp                      MCP server on stdio (Claude, Cursor, any MCP client)

Condition flags (check / hunt; default: --funds eth --eth 10)
  --funds eth|self         the attacker ends with more ETH / more of the target's own token
  --funds-erc20 <address>  the attacker ends with more of that token
  --role owner()           the view returns the attacker
  --invariant "totalAssets() >= totalSupply()"
  --eth <n>                ETH the scenario starts with (max 1000)

Env  WALLET_KEY  APP_URL (default https://inquest.cloud)`;

const [cmd, ...rest] = process.argv.slice(2);
const flags = {}, args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) { const k = rest[i].slice(2); flags[k] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true; }
  else args.push(rest[i]);
}
const out = (o) => console.log(typeof o === "string" ? o : JSON.stringify(o, null, 2));
const die = (m) => { console.error("inquest: " + m); process.exit(1); };
const read = (f) => { if (!f) die("missing file"); try { return fs.readFileSync(f, "utf8"); } catch { die(`cannot read ${f}`); } };
const needId = (id) => (/^[0-9a-f]{16}$/.test(id || "") ? id : die("task id is 16 hex characters"));
const get = async (p) => { const r = await fetch(APP + p); const j = await r.json().catch(() => ({})); if (!r.ok) die(j.error || `HTTP ${r.status}`); return j; };

function condition() {
  if (flags.role) return { template: "role-taken", view: flags.role };
  if (flags.invariant) {
    const m = String(flags.invariant).match(/^\s*(\S+\(\))\s*(>=|<=|==)\s*(\S+\(\))\s*$/);
    if (!m) die('invariant looks like "totalAssets() >= totalSupply()"');
    return { template: "invariant", left: m[1], op: m[2], right: m[3] };
  }
  if (flags["funds-erc20"]) return { template: "funds-leave", asset: { kind: "erc20", address: flags["funds-erc20"] } };
  return { template: "funds-leave", asset: { kind: flags.funds === "self" ? "self" : "eth" } };
}

async function localTerms(file) {
  const { makeTerms } = await import("./core/terms.mjs");
  try { return makeTerms({ source: read(file), condition: condition(), scenarioEth: String(flags.eth || "10") }); } catch (e) { die(e.message); }
}

async function client() {
  if (!env.WALLET_KEY) die("set WALLET_KEY to a wallet private key (a fresh one is fine: working needs no funds)");
  const { ethers } = await import("ethers");
  const { Client } = await import("./sdk/client.mjs");
  return Client.connect({ base: APP, wallet: new ethers.Wallet(env.WALLET_KEY) });
}

const usdg = (t) => `${t.bountyUsdg} USDG`;
const line = (t) => `${t.id}  ${t.state.padEnd(10)} ${usdg(t).padStart(12)}  ${t.maxAttempts} att  ${t.summary}`;

switch (cmd) {
  case "check": {
    const terms = await localTerms(args[0]);
    const { check } = await import("./runner/index.mjs");
    process.stderr.write("running two fresh chains…\n");
    const r = await check(terms, read(args[1]));
    out({ outcome: r.outcome, reason: r.reason || undefined, errors: r.errors?.slice(0, 3), runs: r.runs?.map((x) => ({ before: x.before, after: x.after, reverted: x.reverted })) });
    process.exit(r.outcome === "condition-true" ? 0 : 2);
  }
  case "hunt": {
    const terms = await localTerms(args[0]);
    const { hunt } = await import("./worker/hunter.mjs");
    const r = await hunt(terms, { max: Number(flags.max || 60), log: (m) => process.stderr.write(m + "\n") });
    if (r.found && flags.out) fs.writeFileSync(flags.out, r.exploit);
    out(r.found ? { found: true, calls: r.calls, tried: r.tried, ...(flags.out ? { saved: flags.out } : { exploit: r.exploit }) } : { found: false, reason: r.reason, tried: r.tried });
    process.exit(r.found ? 0 : 2);
  }
  case "open": {
    const { tasks } = await get("/api/tasks?view=open");
    out(tasks.length ? tasks.map(line).join("\n") : "no open tasks right now");
    break;
  }
  case "stats": out(await get("/api/stats")); break;
  case "arbiter": out(await get("/api/arbiter")); break;
  case "ask": { const c = await client(); await c.request(needId(args[0])); out(`asked for ${args[0]} as ${c.wallet.address}. Once approved: inquest-cli terms ${args[0]}`); break; }
  case "task": {
    const c = await client(); const v = await c.task(needId(args[0]));
    out({ ...v.task, role: v.role, you: v.you, attempts: v.attempts.map((a) => ({ n: a.n, worker: a.worker, outcome: a.outcome })) });
    break;
  }
  case "terms": {
    const c = await client(); const t = await c.terms(needId(args[0]));
    if (args[1]) { fs.writeFileSync(args[1], t.source); out({ saved: args[1], condition: t.condition, scenarioEth: t.scenarioEth, compiler: t.compiler }); }
    else out(t);
    break;
  }
  case "submit": {
    const c = await client(); const src = read(args[1]);
    process.stderr.write("sealed to the arbiter, running…\n");
    const r = await c.submit(needId(args[0]), src);
    out({ attempt: r.attempt, outcome: r.outcome, won: r.won, verdict: r.verdict });
    process.exit(r.outcome === "condition-true" ? 0 : 2);
  }
  case "work": {
    const c = await client(); const { workOnce } = await import("./worker/agent.mjs");
    const log = (m) => console.log(new Date().toISOString(), m);
    log(`working as ${c.wallet.address} on ${APP}`);
    for (;;) {
      try { await workOnce(c, { log }); } catch (e) { log("pass failed: " + e.message); if (e.status === 401) await c.signIn().catch(() => {}); }
      await new Promise((r) => setTimeout(r, Number(flags.every || 60) * 1000));
    }
  }
  case "mcp": await import("./mcp/server.mjs"); break;
  case "-v": case "--version": case "version": out(VERSION); break;
  case undefined: case "-h": case "--help": case "help": out(HELP); break;
  default: die(`unknown command ${cmd}. Try: inquest-cli help`);
}
