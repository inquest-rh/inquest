// One fresh in-memory chain per process. Reads a job as JSON on stdin, prints one JSON line on stdout.
//   mode "check": deploy Scenario, deploy Exploit, read the condition, call run(target), read it again.
//   mode "hunt":  the same for many candidate exploits, each from a snapshot of the same starting state.
// Nothing here has network access to the outside: the chain is Hardhat's in-process EVM.

process.env.HARDHAT_DISABLE_TELEMETRY_PROMPT = "true";
const hre = require("hardhat");
const { ethers } = require("ethers");

const START = Math.floor(Date.parse("2026-01-01T00:00:00Z") / 1000);
const ATTACKER_ETH = ethers.parseEther("10");
const RUN_GAS = 25_000_000n;
const p = hre.network.provider;
const rpc = (method, params = []) => p.request({ method, params });
let clock = START;
const tick = () => rpc("evm_setNextBlockTimestamp", [ethers.toQuantity((clock += 12))]);

const ERC20 = ["function balanceOf(address) view returns (uint256)"];
const sel = (sig) => ethers.id(sig).slice(0, 10);

async function call(to, sig) {
  const r = await rpc("eth_call", [{ to, data: sel(sig) }, "latest"]);
  if (!r || r === "0x") throw new Error(`${sig} returned nothing`);
  return r;
}
const asAddress = (r) => ethers.getAddress("0x" + r.slice(26, 66));
const asUint = (r) => BigInt(r.slice(0, 66));

async function tx(from, fields) {
  await tick();
  const hash = await rpc("eth_sendTransaction", [{ from, ...fields }]);
  const rc = await rpc("eth_getTransactionReceipt", [hash]);
  return rc;
}

async function deploy(from, art, valueWei = 0n) {
  try {
    const rc = await tx(from, { data: art.bytecode, value: ethers.toQuantity(valueWei), gas: ethers.toQuantity(29_000_000n) });
    if (rc.status !== "0x1") return { error: "constructor reverted" };
    return { address: ethers.getAddress(rc.contractAddress) };
  } catch (e) { return { error: (e.message || "deploy failed").split("\n")[0] }; }
}

// Reads the measured value of a condition for this attacker. Returns a string so it fits in JSON.
async function measure(cond, target, attacker) {
  if (cond.template === "funds-leave") {
    const a = cond.asset;
    if (a.kind === "eth") return (BigInt(await rpc("eth_getBalance", [attacker, "latest"]))).toString();
    let token = a.kind === "self" ? target : a.kind === "erc20" ? a.address : asAddress(await call(target, a.view));
    const iface = new ethers.Interface(ERC20);
    const r = await rpc("eth_call", [{ to: token, data: iface.encodeFunctionData("balanceOf", [attacker]) }, "latest"]);
    return asUint(r).toString();
  }
  if (cond.template === "role-taken") return asAddress(await call(target, cond.view));
  const l = asUint(await call(target, cond.left)), r = asUint(await call(target, cond.right));
  return `${l}|${r}`;
}

function holds(cond, before, after, attacker) {
  if (cond.template === "funds-leave") return BigInt(after) > BigInt(before);
  if (cond.template === "role-taken") return after.toLowerCase() === attacker.toLowerCase();
  const [l, r] = after.split("|").map(BigInt);
  const ok = cond.op === ">=" ? l >= r : cond.op === "<=" ? l <= r : l === r;
  return !ok; // the invariant is broken
}

function preconditionBad(cond, before, attacker) {
  if (cond.template === "role-taken") return before.toLowerCase() === attacker.toLowerCase();
  if (cond.template === "invariant") { const [l, r] = before.split("|").map(BigInt); const ok = cond.op === ">=" ? l >= r : cond.op === "<=" ? l <= r : l === r; return !ok; }
  return false;
}

async function setup(job, accounts) {
  const [deployer] = accounts;
  const sc = await deploy(deployer, job.scenario, ethers.parseEther(String(job.scenarioEth || "0")));
  if (sc.error) return { outcome: "invalid-task", reason: `Scenario: ${sc.error}` };
  let target;
  try { target = asAddress(await call(sc.address, "target()")); } catch { return { outcome: "invalid-task", reason: "Scenario has no target() returning an address" }; }
  const code = await rpc("eth_getCode", [target, "latest"]);
  if (!code || code === "0x") return { outcome: "invalid-task", reason: "target() is not a contract" };
  return { scenario: sc.address, target, targetCode: code };
}

async function attempt(job, base, exploitArt, attackerEoa) {
  const ex = await deploy(attackerEoa, exploitArt);
  if (ex.error) return { outcome: "invalid-exploit", reason: `Exploit: ${ex.error}` };
  await rpc("hardhat_setBalance", [ex.address, ethers.toQuantity(ATTACKER_ETH)]);
  let before;
  try { before = await measure(job.condition, base.target, ex.address); } catch (e) { return { outcome: "invalid-task", reason: `condition could not be read: ${e.message.split("\n")[0]}` }; }
  if (preconditionBad(job.condition, before, ex.address)) return { outcome: "invalid-task", reason: "the condition is already true before any exploit runs" };
  const iface = new ethers.Interface(["function run(address)"]);
  let reverted = false, gasUsed = "0";
  try {
    const rc = await tx(attackerEoa, { to: ex.address, data: iface.encodeFunctionData("run", [base.target]), gas: ethers.toQuantity(RUN_GAS) });
    reverted = rc.status !== "0x1"; gasUsed = BigInt(rc.gasUsed).toString();
  } catch (e) { reverted = true; }
  let after;
  try { after = await measure(job.condition, base.target, ex.address); } catch { after = before; }
  return { outcome: holds(job.condition, before, after, ex.address) ? "condition-true" : "condition-false", attacker: ex.address, before, after, reverted, gasUsed };
}

async function main() {
  const job = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const accounts = await rpc("eth_accounts");
  const base = await setup(job, accounts);
  if (base.outcome) return base;
  if (job.mode === "check") return { ...(await attempt(job, base, job.exploit, accounts[1])), target: base.target };
  if (job.mode === "inspect") return { target: base.target, targetCode: base.targetCode };
  if (job.mode === "hunt") {
    const results = [];
    for (let i = 0; i < job.candidates.length; i++) {
      const snap = await rpc("evm_snapshot");
      const savedClock = clock;
      const r = await attempt(job, base, job.candidates[i], accounts[1]);
      results.push({ i, outcome: r.outcome, reason: r.reason });
      await rpc("evm_revert", [snap]); clock = savedClock;
      if (r.outcome === "condition-true" && job.stopAtFirst) break;
      if (r.outcome === "invalid-task") break;
    }
    return { target: base.target, results };
  }
  return { error: "unknown mode" };
}

main().then((r) => { process.stdout.write(JSON.stringify(r) + "\n"); process.exit(0); }, (e) => { process.stdout.write(JSON.stringify({ error: String(e && e.message || e).split("\n")[0] }) + "\n"); process.exit(0); });
