// Small pure helpers shared by the pipeline and the edge functions.

const URL_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Unguessable url-safe token (default 32 chars, 192 bits). 64 symbols, so `byte & 63` is uniform. */
export function generateToken(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) out += URL_SAFE[bytes[i] & 63];
  return out;
}

export const isValidToken = (t: unknown): t is string =>
  typeof t === "string" && /^[A-Za-z0-9_-]{32}$/.test(t);

/**
 * Network strength (PRD 9.5), the same formula as public.compute_network_strength():
 * 0.45 recency (1 within 7 days, linear decay to 0 at 90) + 0.35 frequency (meetings in 90 days, cap 6)
 * + 0.20 reciprocity (share of due promises kept both ways, 0.5 when none are due).
 */
export function networkStrength(input: {
  daysSinceLastMet: number | null;
  meetingsLast90: number;
  dueTotal: number;
  dueDone: number;
}): number {
  const d = input.daysSinceLastMet;
  const recency = d == null ? 0 : d <= 7 ? 1 : Math.max(0, 1 - (d - 7) / 83);
  const frequency = Math.min(Math.max(input.meetingsLast90, 0), 6) / 6;
  const reciprocity = input.dueTotal > 0 ? input.dueDone / input.dueTotal : 0.5;
  return Math.round((0.45 * recency + 0.35 * frequency + 0.2 * reciprocity) * 1000) / 1000;
}

export const strengthLabel = (s: number) => (s >= 0.66 ? "High" : s >= 0.33 ? "Medium" : "Low");

/** Replace the em dash (and the spaced en dash used like one) so AI text follows the copy rules. */
export function noEmDash<T>(value: T): T {
  if (typeof value === "string") {
    return value.replace(/\s*—\s*/g, ", ").replace(/\s–\s/g, ", ") as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => noEmDash(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = noEmDash(v);
    return out as T;
  }
  return value;
}

export const isoDate = (s: string | null | undefined): string | null =>
  s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

/** Throw on a supabase-js error result, return data otherwise. */
// deno-lint-ignore no-explicit-any
export function must<T = any>(res: { data: T; error: any }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message ?? JSON.stringify(res.error)}`);
  return res.data;
}

/** "Wednesday, 25 November 2026, 17:31 (2026-11-25)" in the user's timezone. */
export function localDate(iso: string | null, tz: string): string {
  if (!iso) return "unknown date";
  const d = new Date(iso);
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return `${fmt.format(d)} (${ymd})`;
}

/** Kept as a hook: the public copy does not rewrite the Wispr account name (speakers are matched by sales.wispr_account_name). */
export function ownerName<T>(value: T): T {
  return value;
}

export const OWNER_NOTE = "";

/** Wrap a model adapter (no rewriting in this copy). */
// deno-lint-ignore no-explicit-any
export function ownerLlm<R extends { system: string; prompt: string }>(llm: (req: R) => Promise<any>): (req: R) => Promise<any> {
  return async (req) => llm(req);
}
