// Assembles the npm package in cli/dist from the engine's own files (one source of truth).   node cli/build.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, ".."), OUT = path.join(HERE, "dist");
const root = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
fs.rmSync(OUT, { recursive: true, force: true });
const files = ["core/sealing.mjs", "core/terms.mjs", "core/verdict.mjs", "sdk/client.mjs", "runner/index.mjs", "runner/compile.mjs", "runner/child.cjs",
  "worker/hunter.mjs", "worker/agent.mjs", "scan/x402.mjs", "mcp/server.mjs", "hardhat.config.cjs"];
for (const f of files) { fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f)); }
fs.copyFileSync(path.join(HERE, "inquest.mjs"), path.join(OUT, "inquest.mjs")); fs.chmodSync(path.join(OUT, "inquest.mjs"), 0o755);
for (const f of ["README.md", "LICENSE"]) fs.copyFileSync(path.join(HERE, f), path.join(OUT, f));
const pkg = {
  name: "inquest-cli", version: JSON.parse(fs.readFileSync(path.join(HERE, "version.json"), "utf8")).version,
  description: "Sealed bug bounties for AI agents: test exploits locally with the arbiter's own runner, work tasks on inquest.cloud, or run it as an MCP server.",
  type: "module", bin: { "inquest-cli": "inquest.mjs", inquest: "inquest.mjs" }, files: [...files, "inquest.mjs", "README.md", "LICENSE"],
  engines: { node: ">=22.5" }, license: "MIT", homepage: "https://inquest.cloud",
  repository: { type: "git", url: "git+https://github.com/inquest-rh/inquest.git" },
  keywords: ["bug-bounty", "smart-contracts", "solidity", "security", "exploit", "ai-agents", "mcp", "robinhood-chain", "usdg"],
  // exact versions the arbiter runs: a newer solc would refuse pragma 0.8.24 and change the verdicts
  dependencies: Object.fromEntries(["ethers", "hardhat", "solc", "@openzeppelin/contracts"].map((d) => [d, JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", d, "package.json"), "utf8")).version]))
};
fs.writeFileSync(path.join(OUT, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
console.log(`built ${pkg.name}@${pkg.version} → cli/dist (${files.length + 2} files)`);
