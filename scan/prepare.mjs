// Turns a bare contract into a runnable task: writes a Scenario when the code has none, and picks the
// conditions worth checking when the caller gave none. Everything is decided from the compiled ABI.

import { compile } from "../runner/compile.mjs";
import { checkCondition } from "../core/terms.mjs";

const SIMPLE = /^(address|bool|string|bytes32|u?int\d*)$/;
const argFor = (t) => (t === "address" ? "address(this)" : t === "bool" ? "true" : t === "string" ? '"Test"' : t === "bytes32" ? "bytes32(uint256(1))" : t.startsWith("uint") ? `${t}(1_000_000 ether)` : `${t}(int256(1 ether))`);
const fnSig = (f) => `${f.name}(${f.inputs.map((i) => i.type).join(",")})`;

export function prepare(source, { condition = null, scenarioEth = "10" } = {}) {
  const notes = [];
  const base = compile({ "Target.sol": source });
  if (!base.ok) return { error: "the code does not compile", errors: base.errors };
  let src = source;
  let target;
  if (!base.contracts.Scenario) {
    // the most likely target: deployable with simple constructor values, most state-changing functions
    const pick = Object.entries(base.contracts)
      .map(([name, c]) => ({ name, c, ctor: c.abi.find((f) => f.type === "constructor"), fns: c.abi.filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability)).length }))
      .filter((x) => !x.ctor || x.ctor.inputs.every((i) => SIMPLE.test(i.type)))
      .sort((a, b) => b.fns - a.fns)[0];
    if (!pick) return { error: "no contract can be deployed with simple constructor values" };
    target = pick.name;
    const payableCtor = pick.ctor && pick.ctor.stateMutability === "payable";
    const args = pick.ctor ? pick.ctor.inputs.map((i) => argFor(i.type)).join(", ") : "";
    const hasBalanceOf = pick.c.abi.some((f) => f.name === "balanceOf");
    src = source + `

contract Scenario {
    ${target} public immutable deployed;
    constructor() payable {
        deployed = new ${target}${payableCtor ? "{value: msg.value}" : ""}(${args});
        ${payableCtor ? "" : "(bool ok, ) = address(deployed).call{value: msg.value}(\"\"); ok;"}
        ${hasBalanceOf ? `(bool m, ) = address(deployed).call(abi.encodeWithSignature("mint(address,uint256)", address(this), 1_000_000 ether)); m;` : ""}
    }
    function target() external view returns (address) { return address(deployed); }
}
`;
    notes.push(`No Scenario contract was given: one was written that deploys ${target}${args ? ` with (${args})` : ""} and sends it ${scenarioEth} ETH when it accepts ETH.`);
  } else {
    target = null; // the Scenario decides
  }
  const full = compile({ "Target.sol": src });
  if (!full.ok) return { error: "the written Scenario does not compile", errors: full.errors };

  let conditions;
  if (condition && !checkCondition(condition)) conditions = [condition];
  else {
    if (condition) notes.push("The condition given was malformed, so the likely ones were checked instead.");
    const abi = target ? full.contracts[target].abi : Object.values(full.contracts).flatMap((c) => c.abi);
    const views = abi.filter((f) => f.type === "function" && ["view", "pure"].includes(f.stateMutability) && f.inputs.length === 0);
    conditions = [{ template: "funds-leave", asset: { kind: "eth" } }];
    if (abi.some((f) => f.name === "balanceOf" && f.inputs.length === 1)) conditions.push({ template: "funds-leave", asset: { kind: "self" } });
    for (const v of views.filter((v) => v.outputs.length === 1 && v.outputs[0].type === "address")) {
      if (/^(owner|admin|governance|guardian|operator|minter|manager)$/i.test(v.name)) conditions.push({ template: "role-taken", view: fnSig(v) });
      else if (/^(token|asset|underlying|stakingToken|rewardToken)$/i.test(v.name)) conditions.push({ template: "funds-leave", asset: { kind: "erc20-getter", view: fnSig(v) } });
    }
    conditions = conditions.slice(0, 6);
  }
  return { source: src, conditions, notes, target, functions: target ? full.contracts[target].abi.filter((f) => f.type === "function").map(fnSig) : [] };
}
