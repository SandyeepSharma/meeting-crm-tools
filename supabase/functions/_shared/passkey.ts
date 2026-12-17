// WebAuthn verification for the Private area unlock (T22). Platform authenticator (Touch ID / Mac login), ES256 only,
// no attestation: registration stores the credential id and public key, assertions are verified with WebCrypto.
// Pure TypeScript on WebCrypto, so it runs in Deno (edge function) and Node (tests).

export const b64u = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const fromB64u = (s: string): Uint8Array => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const sha256 = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const concat = (a: Uint8Array, b: Uint8Array) => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** DER ECDSA signature (SEQUENCE of two INTEGERs) to the raw r||s form WebCrypto expects. */
export function derToRaw(der: Uint8Array, size = 32): Uint8Array {
  let i = 2; // 0x30, length (short or long form)
  if (der[0] !== 0x30) throw new Error("Bad signature");
  if (der[1] & 0x80) i = 2 + (der[1] & 0x7f);
  const read = () => {
    if (der[i] !== 0x02) throw new Error("Bad signature");
    const len = der[i + 1];
    let v = der.slice(i + 2, i + 2 + len);
    i += 2 + len;
    while (v.length > size && v[0] === 0) v = v.slice(1);
    if (v.length > size) throw new Error("Bad signature");
    const out = new Uint8Array(size);
    out.set(v, size - v.length);
    return out;
  };
  const r = read();
  const s = read();
  return concat(r, s);
}

export type AuthData = { rpIdHash: Uint8Array; userPresent: boolean; userVerified: boolean; signCount: number };

export function parseAuthData(buf: Uint8Array): AuthData {
  if (buf.length < 37) throw new Error("Bad authenticator data");
  const flags = buf[32];
  const signCount = ((buf[33] << 24) | (buf[34] << 16) | (buf[35] << 8) | buf[36]) >>> 0;
  return { rpIdHash: buf.slice(0, 32), userPresent: !!(flags & 1), userVerified: !!(flags & 4), signCount };
}

type ClientData = { type: string; challenge: string; origin: string };
const parseClient = (b64: string): { data: ClientData; raw: Uint8Array } => {
  const raw = fromB64u(b64);
  return { data: JSON.parse(new TextDecoder().decode(raw)), raw };
};

/** Check what the browser signed up on creating a credential. Returns the rpId it was made for. */
export async function verifyRegistration(i: { clientDataJSON: string; authenticatorData: string; challenge: string }): Promise<{ rpId: string }> {
  const { data } = parseClient(i.clientDataJSON);
  if (data.type !== "webauthn.create") throw new Error("Wrong ceremony");
  if (data.challenge !== i.challenge) throw new Error("Challenge does not match");
  const rpId = new URL(data.origin).hostname;
  const auth = parseAuthData(fromB64u(i.authenticatorData));
  if (!same(auth.rpIdHash, await sha256(new TextEncoder().encode(rpId)))) throw new Error("Wrong site");
  if (!auth.userPresent || !auth.userVerified) throw new Error("Touch ID or the Mac login was not confirmed");
  return { rpId };
}

/** Verify a login assertion against the stored public key (base64url SPKI). Returns the new sign count. */
export async function verifyAssertion(i: {
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  publicKey: string;
  challenge: string;
  rpId: string;
  storedSignCount: number;
}): Promise<{ signCount: number }> {
  const { data, raw } = parseClient(i.clientDataJSON);
  if (data.type !== "webauthn.get") throw new Error("Wrong ceremony");
  if (data.challenge !== i.challenge) throw new Error("Challenge does not match");
  if (new URL(data.origin).hostname !== i.rpId) throw new Error("Wrong site");
  const authBytes = fromB64u(i.authenticatorData);
  const auth = parseAuthData(authBytes);
  if (!same(auth.rpIdHash, await sha256(new TextEncoder().encode(i.rpId)))) throw new Error("Wrong site");
  if (!auth.userPresent || !auth.userVerified) throw new Error("Touch ID or the Mac login was not confirmed");
  // a counter that goes backwards means a cloned authenticator (platform keys often stay at 0)
  if ((auth.signCount !== 0 || i.storedSignCount !== 0) && auth.signCount <= i.storedSignCount) throw new Error("Passkey counter went backwards");
  const key = await crypto.subtle.importKey("spki", fromB64u(i.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const signed = concat(authBytes, await sha256(raw));
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRaw(fromB64u(i.signature)), signed);
  if (!ok) throw new Error("Passkey check failed");
  return { signCount: auth.signCount };
}
