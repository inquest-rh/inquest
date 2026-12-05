// The check the arbiter runs for one attempt, and the fast local loop a worker agent uses to search.
//   check(terms, exploitSource): compile target + exploit, then two runs, each on its own fresh chain.
//   Both runs must agree, or the outcome is "inconsistent" (treated as false).

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "./compile.mjs";
import { LIMITS } from "../core/terms.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHILD = path.join(ROOT, "runner", "child.cjs");

export function runChild(job, { timeoutMs = 90_000 } = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ["--no-warnings", CHILD], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, HARDHAT_DISABLE_TELEMETRY_PROMPT: "true" }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const t = setTimeout(() => { c.kill("SIGKILL"); resolve({ outcome: "condition-false", reason: "time limit reached", timeout: true }); }, timeoutMs);
    c.stdout.on("data", (d) => { out += d; if (out.length > 4_000_000) c.kill("SIGKILL"); });
    c.stderr.on("data", (d) => { err += d; if (err.length > 200_000) err = err.slice(-100_000); });
    c.on("close", () => {
      clearTimeout(t);
      const line = out.trim().split("\n").pop();
      try { resolve(JSON.parse(line)); } catch { resolve({ error: "runner crashed", detail: err.trim().split("\n").slice(-3).join(" ") }); }
    });
    c.stdin.end(JSON.stringify(job));
  });
}

const hasImports = (s) => /^\s*import\s/m.test(s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""));

export function compileTask(terms, exploitSource) {
  const target = compile({ "Target.sol": terms.source });
  if (!target.ok) return { outcome: "invalid-task", reason: "target does not compile", errors: target.errors };
  if (!target.contracts.Scenario) return { outcome: "invalid-task", reason: "no deployable contract named Scenario" };
  if (exploitSource == null) return { target };
  if (typeof exploitSource !== "string" || exploitSource.length > LIMITS.exploitChars) return { outcome: "invalid-exploit", reason: `exploit must be under ${LIMITS.exploitChars} characters` };
  if (hasImports(exploitSource)) return { outcome: "invalid-exploit", reason: "the exploit must be one file without imports" };
  const both = compile({ "Target.sol": terms.source, "Exploit.sol": exploitSource });
  if (!both.ok) return { outcome: "invalid-exploit", reason: "exploit does not compile", errors: both.errors };
  const ex = both.contracts.Exploit;
  if (!ex || ex.file !== "Exploit.sol") return { outcome: "invalid-exploit", reason: "no contract named Exploit in the exploit file" };
  if (!ex.abi.some((f) => f.type === "function" && f.name === "run" && f.inputs.length === 1 && f.inputs[0].type === "address")) return { outcome: "invalid-exploit", reason: "Exploit has no run(address target)" };
  return { target, both };
}

/** The arbiter's check: two runs on two fresh chains. */
export async function check(terms, exploitSource) {
  const c = compileTask(terms, exploitSource);
  if (c.outcome) return { ...c, runs: [] };
  const job = { mode: "check", scenario: c.both.contracts.Scenario, exploit: c.both.contracts.Exploit, scenarioEth: terms.scenarioEth, condition: terms.condition };
  const runs = [];
  for (let i = 0; i < 2; i++) runs.push(await runChild(job));
  const strip = (r) => JSON.stringify({ o: r.outcome, b: r.before, a: r.after, g: r.gasUsed, e: r.error });
  const crashed = runs.find((r) => r.error);
  if (crashed) return { outcome: "inconsistent", reason: `runner error: ${crashed.error}`, runs };
  if (strip(runs[0]) !== strip(runs[1])) return { outcome: "inconsistent", reason: "the two runs disagreed", runs };
  return { outcome: runs[0].outcome, reason: runs[0].reason || null, runs };
}
