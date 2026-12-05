import fs from "node:fs";
import { check } from "../runner/index.mjs";
for (const name of fs.readdirSync("fixtures")) {
  const c = JSON.parse(fs.readFileSync(`fixtures/${name}/case.json`, "utf8"));
  const ex = fs.readFileSync(`fixtures/${name}/Exploit.sol`, "utf8");
  for (const v of ["Vulnerable", "Safe"]) {
    const t0 = Date.now();
    const r = await check({ v: 1, source: fs.readFileSync(`fixtures/${name}/${v}.sol`, "utf8"), condition: c.condition, scenarioEth: c.scenarioEth, compiler: "0.8.24" }, ex);
    console.log(name, v, r.outcome, r.reason || "", (Date.now() - t0) + "ms", r.runs?.[0]?.before, "->", r.runs?.[0]?.after, r.errors || "");
  }
}
