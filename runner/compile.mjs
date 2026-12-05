// Compiles untrusted Solidity with solc-js (WebAssembly: no shell, no filesystem, no network).
// Imports are refused except OpenZeppelin 5.1 from node_modules, so a task can use the usual building blocks.

import solc from "solc";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const OZ = path.dirname(require.resolve("@openzeppelin/contracts/package.json"));

function findImport(p) {
  if (!p.startsWith("@openzeppelin/contracts/") || p.includes("..")) return { error: `import not allowed: ${p} (only @openzeppelin/contracts/...)` };
  const f = path.join(OZ, p.slice("@openzeppelin/contracts/".length));
  try { return { contents: fs.readFileSync(f, "utf8") }; } catch { return { error: `not found: ${p}` }; }
}

const cache = new Map();

/** sources: { "Target.sol": "...", "Exploit.sol": "..." } → { ok, contracts: {Name: {abi, bytecode, deployed, immutables, file}}, errors } */
export function compile(sources, { optimize = true } = {}) {
  const key = JSON.stringify(sources) + optimize;
  if (cache.has(key)) return cache.get(key);
  const input = {
    language: "Solidity",
    sources: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, { content: v }])),
    settings: {
      optimizer: { enabled: optimize, runs: 200 },
      evmVersion: "cancun",
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } }
    }
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImport }));
  const errors = (out.errors || []).filter((e) => e.severity === "error").map((e) => e.formattedMessage.trim().split("\n").slice(0, 4).join("\n"));
  const contracts = {};
  for (const [file, cs] of Object.entries(out.contracts || {})) {
    if (!Object.hasOwn(sources, file)) continue; // our own sources only, not library files
    for (const [name, c] of Object.entries(cs)) {
      if (!c.evm.bytecode.object) continue; // interfaces and abstract contracts
      contracts[name] = { abi: c.abi, bytecode: "0x" + c.evm.bytecode.object, deployed: "0x" + c.evm.deployedBytecode.object, immutables: c.evm.deployedBytecode.immutableReferences || {}, file };
    }
  }
  const r = { ok: errors.length === 0, contracts, errors };
  if (cache.size > 200) cache.clear();
  cache.set(key, r);
  return r;
}

// Runtime code with the immutable slots zeroed and the CBOR metadata tail cut, so code read from a chain
// can be matched to the contract that produced it.
export function codeShape(hexCode, immutables = {}) {
  let b = Buffer.from(hexCode.replace(/^0x/, ""), "hex");
  b = Buffer.from(b);
  for (const refs of Object.values(immutables)) for (const { start, length } of refs) b.fill(0, start, start + length);
  if (b.length > 2) {
    const metaLen = b.readUInt16BE(b.length - 2);
    if (metaLen + 2 <= b.length) b = b.subarray(0, b.length - metaLen - 2);
  }
  return b.toString("hex");
}

export const compilerVersion = () => solc.version();
