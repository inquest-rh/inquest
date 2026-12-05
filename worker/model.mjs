// The Hunter's model step: when the fixed patterns find nothing, a language model reads the target and writes an
// Exploit contract. Every draft is compiled and run with the arbiter's own two-run check on this machine; the model
// sees the compiler error or the outcome and tries again. Nothing is submitted unless the local check says
// condition-true, so a wrong draft costs the worker nothing.
//
// Env: HUNTER_LLM_KEY (or NVIDIA_API_KEY), HUNTER_LLM_URL (OpenAI-compatible chat completions; default NVIDIA),
//      HUNTER_LLM_MODEL, HUNTER_LLM_TRIES (default 4). Without a key this step is skipped.

import { check } from "../runner/index.mjs";
import { describeCondition } from "../core/terms.mjs";

const URL = process.env.HUNTER_LLM_URL || "https://integrate.api.nvidia.com/v1/chat/completions";
const MODEL = process.env.HUNTER_LLM_MODEL || "nvidia/nemotron-3-ultra-550b-a55b";
const KEY = () => process.env.HUNTER_LLM_KEY || process.env.NVIDIA_API_KEY || "";
const HEADER = "// SPDX-License-Identifier: MIT\npragma solidity 0.8.24;\n";

const SYSTEM = `You are a smart contract security researcher writing a proof-of-concept exploit for a bug bounty.
You get a Solidity file. Its contract Scenario deploys the target; Scenario has a target() view that returns the target's address.
Write ONE Solidity contract, exactly:

contract Exploit {
    function run(address target) external { ... }
    receive() external payable { ... }   // optional
}

Rules:
- Solidity 0.8.24. Name it Exploit. Do not redeclare or import the target's contracts; call the target through an interface you declare yourself (interfaces with any name are fine) or with low-level calls.
- The Exploit contract is deployed by an attacker account and then holds 10 ETH of its own. run(target) is called once, by the attacker, with no ETH attached.
- The Scenario contract is at 0x5FbDB2315678afecb367f032d93F642f64180aa3 if you need it.
- Whatever the goal says "the attacker" is, it means this Exploit contract.
- No cheatcodes, no console.log, no external calls except to the target (and contracts it points to).
Reply with only the Solidity code for the interfaces you need and the Exploit contract, in one \`\`\`solidity block. No pragma, no license line.`;

function extract(text) {
  const m = /```(?:solidity|sol)?\s*\n([\s\S]*?)```/i.exec(text || "");
  const code = (m ? m[1] : text || "").replace(/^\s*\/\/\s*SPDX[^\n]*\n/m, "").replace(/^\s*pragma[^\n]*\n/gm, "").trim();
  return /contract\s+Exploit\b/.test(code) ? HEADER + code + "\n" : null;
}

async function ask(messages, signal) {
  const r = await fetch(URL, {
    method: "POST", signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY()}` },
    body: JSON.stringify({ model: MODEL, temperature: 0.3, max_tokens: 4000, messages })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`model: ${j.detail || j.error?.message || j.title || "HTTP " + r.status}`);
  return j.choices?.[0]?.message?.content || "";
}

/** Asks the model for exploits until one passes the local two-run check. Returns { found, exploit, tries, reason }. */
export async function modelHunt(terms, { surface, tries = Number(process.env.HUNTER_LLM_TRIES || 4), log = () => {}, timeoutMs = 120_000 } = {}) {
  if (!KEY()) return { found: false, reason: "no model key", tries: 0 };
  const goal = describeCondition(terms.condition);
  const brief = [
    `Goal: make this true by calling run(target): ${goal}.`,
    surface?.name ? `The target is contract ${surface.name}.` : "",
    terms.scenarioEth ? `Scenario was deployed with ${terms.scenarioEth} ETH.` : "",
    "", "```solidity", terms.source, "```"
  ].filter(Boolean).join("\n");
  const messages = [{ role: "system", content: SYSTEM }, { role: "user", content: brief }];
  for (let i = 1; i <= tries; i++) {
    let text;
    try { text = await ask(messages, AbortSignal.timeout(timeoutMs)); } catch (e) { return { found: false, reason: e.message, tries: i - 1 }; }
    const exploit = extract(text);
    messages.push({ role: "assistant", content: text });
    if (!exploit) { log(`model draft ${i}: no Exploit contract in the reply`); messages.push({ role: "user", content: "Your reply had no contract named Exploit. Reply with the full code in one ```solidity block." }); continue; }
    const r = await check(terms, exploit);
    log(`model draft ${i}: ${r.outcome}${r.reason ? " (" + String(r.reason).slice(0, 120) + ")" : ""}`);
    if (r.outcome === "condition-true") return { found: true, exploit, tries: i };
    const why = r.outcome === "invalid-exploit" ? `It did not compile or deploy: ${r.reason}` : r.outcome === "condition-false" ? "It ran, but the goal did not come true." : `The check returned ${r.outcome}: ${r.reason || ""}`;
    messages.push({ role: "user", content: `${why}\nThink about what actually lets the attacker reach the goal, then send a corrected Exploit.` });
  }
  return { found: false, reason: "model drafts did not make the condition true", tries };
}
