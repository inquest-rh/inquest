// Sign-In with Ethereum (EIP-4361), parsed strictly. Ordinary wallets only for now (ecrecover).

import { verifyMessage, getAddress } from "ethers";

export function parseSiwe(msg) {
  if (typeof msg !== "string" || msg.length > 2000) return null;
  const lines = msg.split("\n");
  const m = /^(\S+) wants you to sign in with your Ethereum account:$/.exec(lines[0] || "");
  if (!m || !/^0x[0-9a-fA-F]{40}$/.test(lines[1] || "")) return null;
  const f = {};
  for (const l of lines.slice(2)) { const x = /^(URI|Version|Chain ID|Nonce|Issued At|Expiration Time): (.+)$/.exec(l); if (x) f[x[1]] = x[2]; }
  const statement = lines[2] === "" && lines[3] && !lines[3].includes(": ") ? lines[3] : null;
  return { domain: m[1], address: lines[1], statement, uri: f["URI"], version: f["Version"], chainId: Number(f["Chain ID"]), nonce: f["Nonce"], issuedAt: f["Issued At"], expirationTime: f["Expiration Time"] };
}

export const siweMessage = ({ domain, address, statement, uri, chainId, nonce, issuedAt = new Date().toISOString(), expirationTime }) =>
  `${domain} wants you to sign in with your Ethereum account:\n${getAddress(address)}\n\n${statement}\n\nURI: ${uri}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${issuedAt}` + (expirationTime ? `\nExpiration Time: ${expirationTime}` : "");

/** Returns the checksummed address, or throws with a reason. */
export function verifySiwe({ message, signature, domain, chainId, nonce, statement }) {
  const s = parseSiwe(message);
  if (!s) throw new Error("not a sign-in message");
  if (s.domain !== domain) throw new Error("wrong domain");
  if (s.version !== "1" || s.chainId !== chainId) throw new Error("wrong version or chain");
  if (!nonce || s.nonce !== nonce) throw new Error("wrong or used nonce");
  if (statement && s.statement !== statement) throw new Error("wrong statement");
  const issued = Date.parse(s.issuedAt);
  if (!(issued > Date.now() - 10 * 60_000 && issued < Date.now() + 60_000)) throw new Error("message too old");
  if (s.expirationTime && Date.parse(s.expirationTime) < Date.now()) throw new Error("message expired");
  let who;
  try { who = verifyMessage(message, signature); } catch { throw new Error("bad signature"); }
  if (who.toLowerCase() !== s.address.toLowerCase()) throw new Error("signature does not match the address");
  return getAddress(s.address);
}
