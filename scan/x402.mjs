// x402 "exact" payments in USDG on Robinhood Chain: the payer signs an EIP-3009 TransferWithAuthorization,
// this server checks it and sends it on chain (paying the gas) before the paid work runs.

import { ethers } from "ethers";

const TYPES = { TransferWithAuthorization: [
  { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
  { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }
] };
const TOKEN_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function authorizationState(address, bytes32) view returns (bool)",
  "function eip712Domain() view returns (bytes1, string name, string version, uint256 chainId, address verifyingContract, bytes32, uint256[])",
  "function name() view returns (string)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)"
];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(String(s), "base64").toString("utf8"));

export function createX402({ provider, relayer, asset, payTo, price, chainId = 4663, name, version, resource }) {
  const token = new ethers.Contract(asset, TOKEN_ABI, relayer || provider);
  let domain = name && version ? { name, version, chainId, verifyingContract: asset } : null;
  const network = `eip155:${chainId}`;

  // EIP-5267 when the token has it; otherwise its name() with the version whose separator matches DOMAIN_SEPARATOR()
  // (USDG on Robinhood Chain has no eip712Domain(): it is "Global Dollar", version "1").
  async function getDomain() {
    if (domain) return domain;
    try {
      const d = await token.eip712Domain();
      domain = { name: d.name, version: d.version, chainId, verifyingContract: asset };
    } catch {
      const [n, sep] = await Promise.all([token.name(), token.DOMAIN_SEPARATOR()]);
      const v = ["1", "2"].find((v) => ethers.TypedDataEncoder.hashDomain({ name: n, version: v, chainId, verifyingContract: asset }) === sep);
      if (!v) throw new Error("could not work out the token's EIP-712 domain; set USDG_EIP712_NAME and USDG_EIP712_VERSION");
      domain = { name: n, version: v, chainId, verifyingContract: asset };
    }
    return domain;
  }

  async function requirements() {
    const d = await getDomain();
    return { scheme: "exact", network, amount: String(price), maxAmountRequired: String(price), asset, payTo, resource, description: "One scan", mimeType: "application/json", maxTimeoutSeconds: 120, extra: { name: d.name, version: d.version } };
  }

  async function offer(reason) {
    const r = { x402Version: 2, error: reason || "payment required", accepts: [await requirements()] };
    return { status: 402, headers: { "PAYMENT-REQUIRED": b64(r) }, body: r };
  }

  /** Reads the payment header, verifies it, returns { ok, auth, signature } or { ok:false, reason }. */
  async function verify(headers) {
    const raw = headers["payment-signature"] || headers["x-payment"];
    if (!raw) return { ok: false, reason: "payment required" };
    let p; try { p = unb64(raw); } catch { return { ok: false, reason: "payment header is not base64 JSON" }; }
    const a = p?.payload?.authorization, sig = p?.payload?.signature;
    if (!a || !sig) return { ok: false, reason: "payment payload incomplete" };
    try {
      const auth = { from: ethers.getAddress(a.from), to: ethers.getAddress(a.to), value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: ethers.hexlify(a.nonce) };
      if (auth.to.toLowerCase() !== payTo.toLowerCase()) return { ok: false, reason: "payment goes to the wrong address" };
      if (auth.value < BigInt(price)) return { ok: false, reason: "payment amount too small" };
      const now = BigInt(Math.floor(Date.now() / 1000));
      if (auth.validAfter >= now || auth.validBefore <= now + 6n) return { ok: false, reason: "authorization is not valid now" };
      if (auth.validBefore > now + 600n) return { ok: false, reason: "authorization lasts too long" };
      const signer = ethers.verifyTypedData(await getDomain(), TYPES, auth, sig);
      if (signer.toLowerCase() !== auth.from.toLowerCase()) return { ok: false, reason: "signature does not match the payer" };
      if (await token.authorizationState(auth.from, auth.nonce)) return { ok: false, reason: "authorization already used" };
      if ((await token.balanceOf(auth.from)) < auth.value) return { ok: false, reason: "payer balance too low" };
      return { ok: true, auth, signature: sig };
    } catch (e) { return { ok: false, reason: "payment could not be checked: " + (e.shortMessage || e.message) }; }
  }

  /** Sends the transfer on chain; returns the settlement record for the PAYMENT-RESPONSE header. */
  async function settle({ auth, signature }) {
    if (!relayer) throw new Error("no relayer configured");
    const args = [auth.from, auth.to, auth.value, auth.validAfter, auth.validBefore, auth.nonce];
    let tx;
    try {
      tx = await token["transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,bytes)"](...args, signature);
    } catch (e) {
      // tokens that only take (v, r, s)
      const s = ethers.Signature.from(signature);
      tx = await token["transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)"](...args, s.v, s.r, s.s);
    }
    const rc = await tx.wait();
    if (rc.status !== 1) throw new Error("settlement reverted");
    return { success: true, transaction: tx.hash, network, payer: auth.from };
  }

  return { offer, verify, settle, requirements, encode: b64 };
}

/** Client side: builds the PAYMENT-SIGNATURE header from a 402 offer. */
export async function payHeader(wallet, offer) {
  const req = offer.accepts[0];
  const now = Math.floor(Date.now() / 1000);
  const authorization = { from: wallet.address, to: req.payTo, value: req.amount, validAfter: String(now - 60), validBefore: String(now + 110), nonce: ethers.hexlify(ethers.randomBytes(32)) };
  const domain = { name: req.extra.name, version: req.extra.version, chainId: Number(req.network.split(":")[1]), verifyingContract: req.asset };
  const signature = await wallet.signTypedData(domain, TYPES, authorization);
  return b64({ x402Version: 2, accepted: req, payload: { signature, authorization } });
}
