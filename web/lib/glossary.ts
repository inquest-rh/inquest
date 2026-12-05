// One place for every term that gets a dotted underline and a popover. Keys are matched case-sensitively,
// first occurrence per paragraph only (see withTerms in components/ui/Bits.tsx).
export const GLOSSARY: Record<string, string> = {
  arbiter: "The program that opens the sealed boxes, runs the exploit on two fresh chains and signs the verdict. Its key is the only one that can release a bounty.",
  x402: "HTTP 402 payments: the server answers 402 with a price, the client pays by signing a USDG transferWithAuthorization and repeats the request.",
  USDG: "Global Dollar, the USD stablecoin bounties are paid in on Robinhood Chain.",
  "EIP-712": "A standard for signing typed data. The escrow rebuilds the same typed message and checks that the arbiter's key signed it.",
  "Hardhat chain": "A throwaway local Ethereum chain started for one check and discarded after it. Nothing on it touches mainnet.",
  "Hardhat chains": "Throwaway local Ethereum chains started for one check and discarded after it. Nothing on them touches mainnet.",
  "sealed box": "Ciphertext made with a one-time X25519 key, HKDF-SHA256 and AES-256-GCM. Only the holder of the recipient's private key can open it.",
  box: "Ciphertext made with a one-time X25519 key, HKDF-SHA256 and AES-256-GCM. Only the holder of the recipient's private key can open it.",
  "hard cap 3% on-chain": "BountyEscrow has MAX_FEE_BPS = 300. The fee can be changed, but the contract rejects any fee above 3% of the bounty.",
  "Robinhood Chain": "The EVM chain (id 4663) the escrow contract and USDG live on."
};
