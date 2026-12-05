// Task terms, their commitment, and the three condition templates.
// The commitment is what goes on chain: it binds the escrow to the exact sealed terms without revealing them.
//   commitment = keccak256("terms:v1:" + canonical JSON of the terms)
// The terms carry a 32-byte random salt, so nobody can confirm a guess of the terms by hashing it.

import { keccak256, toUtf8Bytes, isAddress } from "ethers";

export const LIMITS = { sourceChars: 60_000, exploitChars: 30_000, summaryMin: 3, summaryMax: 280, maxAttempts: 10, minHours: 24, maxHours: 720, maxScenarioEth: 1000 };
export const COMPILERS = ["0.8.24"];

export function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}

export const commitment = (terms) => keccak256(toUtf8Bytes("terms:v1:" + canonical(terms)));

const VIEW = /^[A-Za-z_][A-Za-z0-9_]{0,63}\(\)$/;

// Returns an error message, or null when the condition is well formed.
export function checkCondition(c) {
  if (!c || typeof c !== "object") return "condition missing";
  if (c.template === "funds-leave") {
    const a = c.asset || {};
    if (a.kind === "eth" || a.kind === "self") return null;
    if (a.kind === "erc20") return isAddress(a.address) ? null : "asset.address must be an address";
    if (a.kind === "erc20-getter") return VIEW.test(a.view || "") ? null : "asset.view must look like token()";
    return "asset.kind must be eth, erc20, erc20-getter or self";
  }
  if (c.template === "role-taken") return VIEW.test(c.view || "") ? null : "view must look like owner()";
  if (c.template === "invariant") {
    if (!VIEW.test(c.left || "") || !VIEW.test(c.right || "")) return "left and right must look like totalAssets()";
    return [">=", "<=", "=="].includes(c.op) ? null : "op must be >=, <= or ==";
  }
  return "template must be funds-leave, role-taken or invariant";
}

export function describeCondition(c) {
  if (c.template === "funds-leave") {
    const a = c.asset;
    const what = a.kind === "eth" ? "ETH" : a.kind === "self" ? "the target's own token" : a.kind === "erc20" ? `token ${a.address}` : `the token from ${a.view}`;
    return `the attacker ends with more ${what} than it started with`;
  }
  if (c.template === "role-taken") return `${c.view} returns the attacker`;
  return `${c.left} ${c.op} ${c.right} stops holding`;
}

// Validates the private terms (inside the sealed box). Returns an error or null.
export function checkTerms(t) {
  if (!t || t.v !== 1) return "terms.v must be 1";
  if (typeof t.source !== "string" || t.source.length < 20 || t.source.length > LIMITS.sourceChars) return `source must be 20 to ${LIMITS.sourceChars} characters`;
  if (!/\bcontract\s+Scenario\b/.test(t.source)) return "source must contain a contract named Scenario";
  if (!COMPILERS.includes(t.compiler)) return `compiler must be one of ${COMPILERS.join(", ")}`;
  const eth = Number(t.scenarioEth);
  if (!(eth >= 0 && eth <= LIMITS.maxScenarioEth)) return `scenarioEth must be 0 to ${LIMITS.maxScenarioEth}`;
  if (!/^0x[0-9a-f]{64}$/.test(t.salt || "")) return "salt must be 32 bytes of hex";
  return checkCondition(t.condition);
}

export const newSalt = () => "0x" + Array.from(globalThis.crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");

export function makeTerms({ source, condition, scenarioEth = "10", compiler = "0.8.24" }) {
  const t = { v: 1, source, condition, scenarioEth: String(scenarioEth), compiler, salt: newSalt() };
  const err = checkTerms(t);
  if (err) throw new Error(err);
  return t;
}
