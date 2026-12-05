// Hunter: the reference worker agent. First it reads the target's callable surface, writes candidate Exploit
// contracts from fixed patterns, tries them all on one local chain (each from the same snapshot), and confirms the
// first hit with the arbiter's own two-run check. When no pattern works, a language model writes drafts from the
// source (worker/model.mjs), each checked the same way. Nothing is submitted without a local condition-true.
// A failed search costs the worker nothing: no attempt is used.

import { compile, codeShape } from "../runner/compile.mjs";
import { runChild, check } from "../runner/index.mjs";
import { modelHunt } from "./model.mjs";

const SUPPORTED = /^(address|bool|bytes32|bytes|string|u?int\d*)$/;
const ADDR = { self: "address(this)", target: "t", dead: "address(0xdEaD)", deployer: "DEPLOYER" };
const AMOUNT = { one: "1", ether: "1 ether", big: "1_000_000 ether" };

/** Finds the compiled contract that matches the code at target(). */
export async function surface(terms) {
  const c = compile({ "Target.sol": terms.source });
  if (!c.ok || !c.contracts.Scenario) return { error: "target does not compile" };
  const r = await runChild({ mode: "inspect", scenario: c.contracts.Scenario, scenarioEth: terms.scenarioEth, condition: terms.condition });
  if (r.outcome || r.error) return { error: r.reason || r.error };
  const want = codeShape(r.targetCode);
  let name = Object.keys(c.contracts).find((n) => codeShape(c.contracts[n].deployed, c.contracts[n].immutables) === codeShape(r.targetCode, c.contracts[n].immutables));
  if (!name) name = Object.keys(c.contracts).find((n) => codeShape(c.contracts[n].deployed) === want);
  if (!name) return { error: "could not tell which contract target() is" };
  const fns = c.contracts[name].abi.filter((f) => f.type === "function" && f.stateMutability !== "view" && f.stateMutability !== "pure" && f.inputs.every((i) => SUPPORTED.test(i.type)))
    .map((f) => ({ name: f.name, sig: `${f.name}(${f.inputs.map((i) => i.type).join(",")})`, inputs: f.inputs.map((i) => i.type), payable: f.stateMutability === "payable" }));
  const views = c.contracts[name].abi.filter((f) => f.type === "function" && (f.stateMutability === "view" || f.stateMutability === "pure") && f.inputs.length === 0)
    .map((f) => ({ sig: `${f.name}()`, out: f.outputs.map((o) => o.type) }));
  return { name, target: r.target, fns, views, scenarioAddress: "0x5FbDB2315678afecb367f032d93F642f64180aa3" };
}

function arg(type, p, idx) {
  if (type === "address") return idx === 0 && p.addr === "deployer" ? "DEPLOYER" : ADDR[p.addr === "deployer" ? "self" : p.addr];
  if (type === "bool") return "true";
  if (type === "bytes32") return "bytes32(uint256(1))";
  if (type === "bytes") return 'bytes("")';
  if (type === "string") return 'string("")';
  // through uint256 first: a literal like 1 ether cannot be converted straight to a narrow type such as uint8
  if (type.startsWith("uint")) return type === "uint256" || type === "uint" ? `${type}(${AMOUNT[p.amount]})` : `${type}(uint256(${AMOUNT[p.amount]}))`;
  return `${type}(int256(${AMOUNT[p.amount]}))`;
}
const callData = (f, p) => { let a = 0; return `abi.encodeWithSignature("${f.sig}"${f.inputs.map((t) => ", " + arg(t, p, t === "address" ? a++ : -1)).join("")})`; };

function contractSource(i, payables, actions, p, reentry) {
  const value = p.value === "ether" ? "1 ether" : "0.01 ether";
  return `contract Exploit${i} {
    address constant DEPLOYER = ${"0x5FbDB2315678afecb367f032d93F642f64180aa3"};
    address t; uint256 n; bool ok;
    receive() external payable {${reentry ? ` if (n < 25 && t.balance > 0) { n++; (ok, ) = t.call(${callData(reentry, p)}); }` : ""} }
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) { return 0x150b7a02; }
    function run(address target) external {
        t = target;
${payables.map((f) => `        (ok, ) = t.call{value: ${value}}(${callData(f, p)});`).join("\n")}
        for (uint256 r = 0; r < ${p.repeat}; r++) {
${actions.map((f) => `            (ok, ) = t.call(${callData(f, p)});`).join("\n")}
        }
    }
}`;
}

/** Candidate list, most specific first: one function at a time, then all together, then re-entry patterns. */
export function candidates(s, max = 60) {
  const out = [];
  const pay = s.fns.filter((f) => f.payable), act = s.fns.filter((f) => !f.payable);
  const profiles = [];
  for (const addr of ["self", "deployer", "target", "dead"]) for (const amount of ["ether", "one", "big"]) profiles.push({ addr, amount, value: "ether", repeat: 1 });
  const add = (payables, actions, p, reentry = null) => out.length < max && out.push({ payables, actions, p, reentry });
  for (const f of act) for (const p of profiles.slice(0, 6)) add(pay, [f], p);
  for (const p of profiles) add(pay, act, p);
  for (const r of act.filter((f) => f.inputs.length <= 1)) for (const amount of ["ether", "one"]) add(pay, [r], { addr: "self", amount, value: "ether", repeat: 1 }, r);
  for (const f of act) add(pay, [f], { addr: "self", amount: "ether", value: "ether", repeat: 3 });
  return out.slice(0, max);
}

const HEADER = "// SPDX-License-Identifier: MIT\npragma solidity 0.8.24;\n";

/** Searches for an exploit. Returns { found, exploit, tried, reason }. The exploit is confirmed with the two-run check. */
export async function hunt(terms, opts = {}) {
  const r = await patternHunt(terms, opts);
  if (r.found || opts.model === false || /does not compile|could not tell/.test(r.reason || "")) return r;
  const m = await modelHunt(terms, { surface: r.surface, log: opts.log });
  if (m.found) return { found: true, exploit: m.exploit, tried: (r.tried || 0) + m.tries, target: r.target, calls: ["model draft " + m.tries], by: "model" };
  return { ...r, reason: `${r.reason}; model: ${m.reason}`, tried: (r.tried || 0) + m.tries };
}

async function patternHunt(terms, { max = 60, log = () => {} } = {}) {
  const s = await surface(terms);
  if (s.error) return { found: false, reason: s.error, tried: 0 };
  const list = candidates(s, max);
  if (!list.length) return { found: false, reason: "no callable functions on the target", tried: 0, surface: s };
  const file = HEADER + list.map((c, i) => contractSource(i, c.payables, c.actions, c.p, c.reentry)).join("\n\n");
  const comp = compile({ "Target.sol": terms.source, "Exploit.sol": file });
  if (!comp.ok) return { found: false, reason: "candidate compile failed: " + comp.errors[0], tried: 0 };
  const r = await runChild({ mode: "hunt", scenario: comp.contracts.Scenario, candidates: list.map((_, i) => comp.contracts[`Exploit${i}`]), scenarioEth: terms.scenarioEth, condition: terms.condition, stopAtFirst: true }, { timeoutMs: 120_000 });
  if (r.outcome) return { found: false, reason: r.reason, tried: 0 };
  if (r.error) return { found: false, reason: r.error, tried: 0 };
  const hit = r.results.find((x) => x.outcome === "condition-true");
  log(`${s.name}: ${s.fns.length} functions, tried ${r.results.length} candidates, ${hit ? "hit #" + hit.i : "no hit"}`);
  if (!hit) return { found: false, reason: "no candidate made the condition true", tried: r.results.length, target: s.name, surface: s };
  const exploit = HEADER + contractSource(hit.i, list[hit.i].payables, list[hit.i].actions, list[hit.i].p, list[hit.i].reentry).replace(`contract Exploit${hit.i} `, "contract Exploit ");
  const confirm = await check(terms, exploit);
  if (confirm.outcome !== "condition-true") return { found: false, reason: `local confirm gave ${confirm.outcome}`, tried: r.results.length };
  return { found: true, exploit, tried: r.results.length, target: s.name, calls: [...list[hit.i].actions.map((f) => f.sig), ...(list[hit.i].reentry ? ["re-entry " + list[hit.i].reentry.sig] : [])] };
}
