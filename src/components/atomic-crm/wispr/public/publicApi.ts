// No-login calls to the public edge functions (recap-public, proposal-public). The token in the
// URL is the only key; the functions return an explicit allowlist of fields (PRD 7.6, 7.7).
import { config } from "../../root/config";

export class PublicError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const fnUrl = (name: string) =>
  `${(config.supabaseUrl ?? "").replace(/\/$/, "")}/functions/v1/${name}`;

const headers = (): Record<string, string> => {
  const key = config.supabasePublishableKey;
  return key ? { apikey: key, "Content-Type": "application/json" } : { "Content-Type": "application/json" };
};

const read = async (res: Response) => {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new PublicError(res.status, body?.message ?? "Something went wrong");
  return body;
};

export const getPublic = async <T>(fn: string, token: string): Promise<T> => {
  if (!config.supabaseUrl) throw new PublicError(503, "Public pages need the Supabase backend.");
  const res = await fetch(`${fnUrl(fn)}?token=${encodeURIComponent(token)}`, {
    headers: headers(),
  });
  return read(res);
};

export const postPublic = async <T = { ok: boolean }>(
  fn: string,
  body: Record<string, unknown>,
): Promise<T> => {
  const res = await fetch(fnUrl(fn), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });
  return read(res);
};

/** Fire and forget, for tracking (booking click, section read). Never blocks the client. */
export const trackPublic = (fn: string, body: Record<string, unknown>) => {
  postPublic(fn, body).catch(() => undefined);
};

/** The share link for a token, hash routed like the rest of the app. */
export const publicLink = (kind: "r" | "p", token: string) =>
  `${window.location.origin}${window.location.pathname}#/${kind}/${token}`;
