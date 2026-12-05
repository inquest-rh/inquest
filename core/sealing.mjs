// Sealed boxes: data encrypted so exactly one X25519 key can open it.
// Uses only WebCrypto, so this same file runs in the browser, the arbiter, the app server and worker agents.
//
// seal(to, context, bytes):
//   a fresh ephemeral X25519 pair per box; shared = ECDH(ephemeral, recipient)
//   key = HKDF-SHA256(shared, salt = ephPub || recipientPub, info = "box:v1:" + context) -> AES-256-GCM
//   the context is also the GCM additional data, so a box opened under any other context fails.
// The box names the recipient key (so a holder of several keys can pick one) but never the sender.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
export const unhex = (h) => {
  const s = String(h).replace(/^0x/, "");
  if (!/^([0-9a-f]{2})*$/i.test(s)) throw new Error("bad hex");
  return Uint8Array.from(s.match(/../g) || [], (b) => parseInt(b, 16));
};
const b64 = (u8) => (typeof Buffer !== "undefined" ? Buffer.from(u8).toString("base64") : btoa(String.fromCharCode(...u8)));
const unb64 = (s) => (typeof Buffer !== "undefined" ? new Uint8Array(Buffer.from(s, "base64")) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

// PKCS#8 wrapper for a raw 32-byte X25519 private key (RFC 8410)
const PKCS8_X25519 = unhex("302e020100300506032b656e04220420");
const CONTEXT = /^[a-z][a-z0-9-]{1,31}(:[A-Za-z0-9_-]{1,64}){0,3}$/;

export async function keyFromSeed(seed32) {
  if (seed32.length !== 32) throw new Error("seed must be 32 bytes");
  const priv = await subtle.importKey("pkcs8", cat(PKCS8_X25519, seed32), { name: "X25519" }, true, ["deriveBits"]);
  const jwk = await subtle.exportKey("jwk", priv);
  const pub = unb64(jwk.x.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (jwk.x.length % 4)) % 4));
  return { privateKey: priv, publicKey: hex(pub), seed: seed32 };
}

export async function newKey() {
  return keyFromSeed(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

// The exact text a wallet signs to unlock its sealing key. Signing it again gives the same key on any device.
export const sealingMessage = (brand, origin, address) =>
  `Unlock your ${brand} sealing key (v1)\n\nThis creates the private key that opens tasks sealed to you. It is not a transaction and costs nothing.\nOnly sign this on ${origin}: anyone holding this signature can read what was sealed to you.\n\nWallet: ${String(address).toLowerCase()}`;

export async function keyFromSignature(signatureHex) {
  const sig = unhex(signatureHex);
  if (sig.length < 64) throw new Error("signature too short");
  const seed = new Uint8Array(await subtle.digest("SHA-256", cat(enc.encode("sealing-key:v1:"), sig)));
  return keyFromSeed(seed);
}

async function boxKey(shared, ephPub, toPub, context) {
  const ikm = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: cat(ephPub, toPub), info: enc.encode("box:v1:" + context) }, ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const pubKey = (h) => subtle.importKey("raw", unhex(h), { name: "X25519" }, false, []);

export async function seal(toPublicHex, context, data) {
  if (!CONTEXT.test(context)) throw new Error("bad context");
  const to = unhex(toPublicHex);
  if (to.length !== 32) throw new Error("recipient key must be 32 bytes");
  const eph = await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
  const ephPub = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const shared = new Uint8Array(await subtle.deriveBits({ name: "X25519", public: await pubKey(toPublicHex) }, eph.privateKey, 256));
  const key = await boxKey(shared, ephPub, to, context);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(context) }, key, bytes));
  return { v: 1, to: hex(to), epk: hex(ephPub), iv: hex(iv), ct: b64(ct) };
}

export async function open(key, context, box) {
  if (!box || box.v !== 1) throw new Error("not a box");
  if (box.to !== key.publicKey) throw new Error("box is sealed to another key");
  const ephPub = unhex(box.epk);
  const shared = new Uint8Array(await subtle.deriveBits({ name: "X25519", public: await pubKey(box.epk) }, key.privateKey, 256));
  const k = await boxKey(shared, ephPub, unhex(box.to), context);
  try {
    return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: unhex(box.iv), additionalData: enc.encode(context) }, k, unb64(box.ct)));
  } catch {
    throw new Error("box did not open (wrong key or wrong context)");
  }
}

export const sealJSON = (to, context, obj) => seal(to, context, JSON.stringify(obj));
export const openJSON = async (key, context, box) => JSON.parse(dec.decode(await open(key, context, box)));

// What the server checks without being able to read anything
export function isBox(b) {
  return !!b && b.v === 1 && /^[0-9a-f]{64}$/.test(b.to) && /^[0-9a-f]{64}$/.test(b.epk) && /^[0-9a-f]{24}$/.test(b.iv) && typeof b.ct === "string" && b.ct.length > 0 && b.ct.length < 1_500_000;
}
