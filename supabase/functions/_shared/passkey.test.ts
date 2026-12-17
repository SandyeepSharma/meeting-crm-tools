import { describe, expect, it } from "vitest";
import { b64u, derToRaw, verifyAssertion, verifyRegistration } from "./passkey.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const sha = async (d: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", d));
const rawToDer = (raw: Uint8Array) => {
  const int = (v: Uint8Array) => {
    let x = v;
    while (x.length > 1 && x[0] === 0) x = x.slice(1);
    if (x[0] & 0x80) x = Uint8Array.from([0, ...x]);
    return Uint8Array.from([2, x.length, ...x]);
  };
  const r = int(raw.slice(0, 32));
  const s = int(raw.slice(32));
  return Uint8Array.from([0x30, r.length + s.length, ...r, ...s]);
};

async function authData(rpId: string, flags: number, count: number) {
  const out = new Uint8Array(37);
  out.set(await sha(enc(rpId)));
  out[32] = flags;
  new DataView(out.buffer).setUint32(33, count);
  return out;
}

async function setup() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = b64u(await crypto.subtle.exportKey("spki", kp.publicKey));
  const client = (type: string, challenge: string, origin = "http://localhost:5173") => enc(JSON.stringify({ type, challenge, origin }));
  const sign = async (ad: Uint8Array, cd: Uint8Array) =>
    b64u(rawToDer(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, Uint8Array.from([...ad, ...(await sha(cd))])))));
  return { spki, client, sign };
}

describe("passkey verification (T22)", () => {
  it("converts a DER signature to raw r||s", () => {
    const raw = Uint8Array.from({ length: 64 }, (_, i) => (i === 0 ? 0xf0 : i + 1));
    expect(Array.from(derToRaw(rawToDer(raw)))).toEqual(Array.from(raw));
  });

  it("accepts a registration made for this site with Touch ID", async () => {
    const { client } = await setup();
    const ad = await authData("localhost", 0x45, 0);
    const out = await verifyRegistration({ clientDataJSON: b64u(client("webauthn.create", "abc")), authenticatorData: b64u(ad), challenge: "abc" });
    expect(out.rpId).toBe("localhost");
    await expect(verifyRegistration({ clientDataJSON: b64u(client("webauthn.create", "abc")), authenticatorData: b64u(await authData("localhost", 0x41, 0)), challenge: "abc" })).rejects.toThrow(/confirmed/);
    await expect(verifyRegistration({ clientDataJSON: b64u(client("webauthn.create", "zzz")), authenticatorData: b64u(ad), challenge: "abc" })).rejects.toThrow(/Challenge/);
  });

  it("verifies a signed assertion and rejects tampering, wrong site, wrong challenge", async () => {
    const { spki, client, sign } = await setup();
    const ad = await authData("localhost", 0x05, 0);
    const cd = client("webauthn.get", "chal1");
    const base = { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: await sign(ad, cd), publicKey: spki, challenge: "chal1", rpId: "localhost", storedSignCount: 0 };
    await expect(verifyAssertion(base)).resolves.toEqual({ signCount: 0 });
    await expect(verifyAssertion({ ...base, challenge: "other" })).rejects.toThrow(/Challenge/);
    await expect(verifyAssertion({ ...base, rpId: "evil.example" })).rejects.toThrow(/Wrong site/);
    const other = await sign(await authData("localhost", 0x05, 0), client("webauthn.get", "different"));
    await expect(verifyAssertion({ ...base, signature: other })).rejects.toThrow(/Passkey check failed/);
    const noUv = await authData("localhost", 0x01, 0);
    await expect(verifyAssertion({ ...base, authenticatorData: b64u(noUv), signature: await sign(noUv, cd) })).rejects.toThrow(/confirmed/);
  });
});
