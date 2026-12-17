// Unlock state of the Private area (T22). The unlock token lives in memory only, so a reload locks it. It expires on the
// server after 15 idle minutes and the page also locks itself on the same idle rule.
import { useSyncExternalStore } from "react";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import { callAi } from "../ai/aiClient";

export const IDLE_MS = 15 * 60 * 1000;

type State = { token: string | null; lastActive: number };
let state: State = { token: null, lastActive: 0 };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (s: State) => {
  state = s;
  emit();
};

export const useVaultToken = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state.token,
  );
export const getToken = () => state.token;

export const lock = async () => {
  const t = state.token;
  set({ token: null, lastActive: 0 });
  if (t) await getSupabaseClient().rpc("private_lock", { p_token: t });
};

const unlockedWith = (token: string) => set({ token, lastActive: Date.now() });

/** Call on user activity while unlocked. */
export const markActive = () => {
  if (state.token) state.lastActive = Date.now();
};
export const idleExpired = () => !!state.token && Date.now() - state.lastActive > IDLE_MS;

/** Run a vault rpc. A "Locked" answer from the server locks the page too. */
export async function vaultRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fn, { p_token: state.token, ...args });
  if (error) {
    if (/Locked/.test(error.message)) set({ token: null, lastActive: 0 });
    throw new Error(error.message);
  }
  return data as T;
}

export type VaultStatus = { has_passcode: boolean; has_passkey: boolean };
export async function vaultStatus(): Promise<VaultStatus> {
  const { data, error } = await getSupabaseClient().rpc("private_status");
  if (error) throw new Error(error.message);
  return data as VaultStatus;
}

export const passkeysSupported = () =>
  typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

const b64u = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
};

/** Touch ID, Windows Hello or the device login (a platform passkey). Registers a passkey on first use. */
export async function unlockWithPasskey(hasPasskey: boolean): Promise<void> {
  if (!passkeysSupported()) throw new Error("This browser cannot use a passkey here. Use the passcode.");
  if (!hasPasskey) return registerPasskey();
  const opts = await callAi({ action: "private_passkey", step: "auth_options" });
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: fromB64u(opts.challenge!),
      rpId: location.hostname,
      allowCredentials: (opts.credential_ids ?? []).map((id) => ({ type: "public-key" as const, id: fromB64u(id), transports: ["internal"] as AuthenticatorTransport[] })),
      userVerification: "required",
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Cancelled");
  const r = cred.response as AuthenticatorAssertionResponse;
  const res = await callAi({
    action: "private_passkey",
    step: "auth",
    challenge: opts.challenge,
    credential_id: b64u(cred.rawId),
    client_data: b64u(r.clientDataJSON),
    authenticator_data: b64u(r.authenticatorData),
    signature: b64u(r.signature),
  });
  unlockedWith(res.token!);
}

/** Create the platform passkey (needs an unlocked vault when one already exists), then stay unlocked. */
export async function registerPasskey(): Promise<void> {
  if (!passkeysSupported()) throw new Error("This browser cannot create a passkey here.");
  const opts = await callAi({ action: "private_passkey", step: "register_options", token: state.token });
  const { data: u } = await getSupabaseClient().auth.getUser();
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: fromB64u(opts.challenge!),
      rp: { id: location.hostname, name: "Wispr CRM" },
      user: { id: new TextEncoder().encode(u.user?.id ?? "user"), name: u.user?.email ?? "user", displayName: "Private sessions" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
      excludeCredentials: (opts.credential_ids ?? []).map((id) => ({ type: "public-key" as const, id: fromB64u(id) })),
      attestation: "none",
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Cancelled");
  const r = cred.response as AuthenticatorAttestationResponse;
  const spki = r.getPublicKey?.();
  const authData = r.getAuthenticatorData?.();
  if (!spki || !authData) throw new Error("This browser cannot read the passkey. Use the passcode.");
  const res = await callAi({
    action: "private_passkey",
    step: "register",
    challenge: opts.challenge,
    token: state.token,
    credential_id: b64u(cred.rawId),
    public_key: b64u(spki),
    client_data: b64u(r.clientDataJSON),
    authenticator_data: b64u(authData),
  });
  unlockedWith(res.token!);
}

export async function unlockWithPasscode(passcode: string): Promise<void> {
  const { data, error } = await getSupabaseClient().rpc("private_unlock", { p_passcode: passcode });
  if (error) throw new Error(error.message);
  if (!data?.ok) throw new Error(data?.error ?? "Wrong passcode");
  unlockedWith(data.token);
}

/** Recovery passcode: set it once (unlocked), change it with the old one. */
export async function setPasscode(next: string, old?: string): Promise<void> {
  const { data, error } = await getSupabaseClient().rpc("private_set_passcode", { p_new: next, p_old: old ?? null });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The current passcode is wrong");
}
