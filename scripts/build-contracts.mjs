// Compiles the escrow (and the test token) to contracts/out/<Name>.json with abi + bytecode.
import fs from "node:fs";
import { compile, compilerVersion } from "../runner/compile.mjs";
const files = { "BountyEscrow.sol": "contracts/BountyEscrow.sol", "MockUSDG.sol": "contracts/test/MockUSDG.sol" };
const r = compile(Object.fromEntries(Object.entries(files).map(([k, f]) => [k, fs.readFileSync(f, "utf8")])));
if (!r.ok) { console.error(r.errors.join("\n\n")); process.exit(1); }
fs.mkdirSync("contracts/out", { recursive: true });
for (const n of ["BountyEscrow", "MockUSDG"]) fs.writeFileSync(`contracts/out/${n}.json`, JSON.stringify({ contractName: n, compiler: compilerVersion(), abi: r.contracts[n].abi, bytecode: r.contracts[n].bytecode }, null, 1));
console.log("built", compilerVersion());
