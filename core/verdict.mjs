// The arbiter's verdict: an EIP-712 signature the escrow contract checks on chain before it releases a bounty.
// The same struct is in contracts/BountyEscrow.sol; keep the two in step.

import { TypedDataEncoder, verifyTypedData, keccak256, toUtf8Bytes } from "ethers";

export const OUTCOMES = ["condition-false", "condition-true", "invalid-exploit", "invalid-task", "inconsistent"];
export const VERDICT_TYPES = {
  Verdict: [
    { name: "deal", type: "bytes32" },
    { name: "attempt", type: "uint32" },
    { name: "terms", type: "bytes32" },
    { name: "payee", type: "address" },
    { name: "outcome", type: "uint8" },
    { name: "exploit", type: "bytes32" }
  ]
};

export const domainOf = (chainId, escrow) => ({ name: "Bounty Escrow Arbiter", version: "1", chainId: Number(chainId), verifyingContract: escrow });
export const dealId = (taskId) => keccak256(toUtf8Bytes("task:" + taskId));
export const exploitHash = (src) => keccak256(toUtf8Bytes(src));

export async function signVerdict(wallet, domain, v) {
  return wallet.signTypedData(domain, VERDICT_TYPES, v);
}

export function verdictSigner(domain, v, signature) {
  return verifyTypedData(domain, VERDICT_TYPES, v, signature);
}

export const verdictDigest = (domain, v) => TypedDataEncoder.hash(domain, VERDICT_TYPES, v);
