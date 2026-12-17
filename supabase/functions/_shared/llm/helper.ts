// LLM adapter that forwards to the local agent helper (scripts/agent-helper), which runs
// `claude -p` with the user's Claude Code subscription. Used when there is no ANTHROPIC_API_KEY.
import type { Llm, LlmRequest } from "../pipeline/types.ts";

export function helperLlm(baseUrl: string, token: string): Llm {
  return async (req: LlmRequest) => {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/complete`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(req),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error ?? `Agent helper failed (${res.status})`);
    if (body.usage) req.onUsage?.(body.usage);
    return body.result;
  };
}

/** POST to an agent helper endpoint and return the JSON body. Throws a readable error when the helper is down. */
export async function callHelper(baseUrl: string, token: string, path: string, payload: unknown, timeoutMs = 600000) {
  let res: Response;
  try {
    res = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(payload ?? {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error("The local agent helper is not running. Start it with `npm run agent:helper`.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `Agent helper failed (${res.status})`);
  return body;
}
