import fs from "node:fs";
import { hunt } from "../worker/hunter.mjs";
const DIR = process.argv[2] || "fixtures";
for (const name of fs.readdirSync(DIR)) {
  const c = JSON.parse(fs.readFileSync(`${DIR}/${name}/case.json`, "utf8"));
  for (const v of ["Vulnerable", "Safe"]) {
    const t0 = Date.now();
    const r = await hunt({ v: 1, source: fs.readFileSync(`${DIR}/${name}/${v}.sol`, "utf8"), condition: c.condition, scenarioEth: c.scenarioEth, compiler: "0.8.24" });
    console.log(name.padEnd(16), v.padEnd(10), r.found ? "FOUND" : "none ", `tried ${r.tried}`, `${Date.now() - t0}ms`, r.calls ? r.calls.join(" ") : r.reason);
  }
}
