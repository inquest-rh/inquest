// Reads the escrow on chain. The app never moves money: it checks what wallets and the arbiter already did.

import { ethers } from "ethers";
import { dealId } from "../core/verdict.mjs";

export const ESCROW_ABI = [
  "event Locked(bytes32 indexed id, address indexed payer, address indexed payee, uint96 amount, uint256 fee, uint40 expiry, bytes32 terms)",
  "event Released(bytes32 indexed id, address indexed payee, uint96 amount, uint32 attempt, bytes32 exploit)",
  "event Refunded(bytes32 indexed id, address indexed payer, uint96 amount)",
  "function deals(bytes32) view returns (address payer, uint40 expiry, uint8 state, address payee, uint96 amount, bytes32 terms)",
  "function feeBps() view returns (uint16)",
  "function maxBounty() view returns (uint96)",
  "function arbiter() view returns (address)",
  "function lock(bytes32 id, address payee, uint96 amount, uint40 expiry, bytes32 terms)",
  "function release(bytes32 id, uint32 attempt, bytes32 exploit, bytes signature)",
  "function refund(bytes32 id)"
];
const ERC20_ABI = ["function approve(address,uint256) returns (bool)", "function allowance(address,address) view returns (uint256)", "function balanceOf(address) view returns (uint256)"];
export const STATE = ["none", "locked", "released", "refunded"];

export function createChain({ rpcUrl, chainId, escrow, usdg }) {
  if (!rpcUrl || !escrow) return null;
  const provider = new ethers.JsonRpcProvider(rpcUrl, chainId, { staticNetwork: true });
  const esc = new ethers.Contract(escrow, ESCROW_ABI, provider);
  const iface = esc.interface;
  const erc = new ethers.Interface(ERC20_ABI);

  async function deal(taskId) {
    const d = await esc.deals(dealId(taskId));
    return { payer: d.payer, expiry: Number(d.expiry), state: STATE[Number(d.state)], payee: d.payee, amount: d.amount, terms: d.terms };
  }

  // Finds the escrow event of this kind for this deal in a transaction's logs
  async function eventIn(txHash, name, taskId) {
    const rc = await provider.getTransactionReceipt(txHash);
    if (!rc) return { pending: true };
    if (rc.status !== 1) return { failed: true };
    for (const l of rc.logs) {
      if (l.address.toLowerCase() !== escrow.toLowerCase()) continue;
      let ev; try { ev = iface.parseLog(l); } catch { continue; }
      if (ev && ev.name === name && ev.args.id === dealId(taskId)) return { ev: ev.args, block: rc.blockNumber };
    }
    return { missing: true };
  }

  // The lock transaction for this deal, found from the chain alone (for when the wallet never reported it back)
  async function findLock(taskId, back = 400_000, step = 50_000) {
    const topics = [iface.getEvent("Locked").topicHash, dealId(taskId)];
    const head = await provider.getBlockNumber();
    for (let to = head; to > head - back; to -= step) {
      const logs = await provider.getLogs({ address: escrow, topics, fromBlock: Math.max(0, to - step + 1), toBlock: to });
      if (logs.length) return logs[logs.length - 1].transactionHash;
    }
    return null;
  }

  async function fee() { return Number(await esc.feeBps()); }
  async function now() { return Number((await provider.send("eth_getBlockByNumber", ["latest", false])).timestamp); } // uncached

  // Unsigned transactions the requester's wallet sends: approve (bounty + fee), then lock
  function lockTxs({ taskId, payee, amount, fee: feeUnits, expiry, terms }) {
    return [
      { to: usdg, data: erc.encodeFunctionData("approve", [escrow, amount + feeUnits]), label: "Approve USDG" },
      { to: escrow, data: iface.encodeFunctionData("lock", [dealId(taskId), payee, amount, expiry, terms]), label: "Lock bounty" }
    ];
  }
  const refundTx = (taskId) => ({ to: escrow, data: iface.encodeFunctionData("refund", [dealId(taskId)]), label: "Refund bounty" });
  const releaseTx = (taskId, attempt, exploit, signature) => ({ to: escrow, data: iface.encodeFunctionData("release", [dealId(taskId), attempt, exploit, signature]), label: "Release bounty" });

  return { provider, deal, eventIn, findLock, fee, now, lockTxs, refundTx, releaseTx, escrow, usdg };
}
