// Edge-only helpers for the Wispr CRM functions: auth, CORS, model and embedding wiring.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient, type User } from "jsr:@supabase/supabase-js@2";
import { supabaseAdmin } from "./supabaseAdmin.ts";
import type { Embed, Llm, PipelineContext } from "./pipeline/types.ts";
import { anthropicLlm } from "./llm/anthropic.ts";
import { ownerLlm } from "./pipeline/util.ts";
import { callHelper, helperLlm } from "./llm/helper.ts";

export const wisprCors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...wisprCors } });

export const jsonError = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  json({ status, message, ...extra }, status);

export const bearer = (req: Request) => {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
};

/**
 * Service token sent by local scripts. Read from `x-wispr-token` because the API gateway rewrites
 * the Authorization header of requests made with the new sb_secret keys.
 */
export const serviceToken = (req: Request) => req.headers.get("x-wispr-token")?.trim() || bearer(req);

function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Service callers (Wispr sync, agent helper) send a shared token: INGEST_TOKEN or AGENT_HELPER_TOKEN
 * when set, else the project's secret key (SUPABASE_SECRET_KEYS) or the service role key.
 */
/** The project's secret keys (sb_secret_...), exposed to functions as a JSON map. */
function secretKeys(): string[] {
  try {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
    const parsed = raw ? JSON.parse(raw) : {};
    return Object.values(parsed).filter((v): v is string => typeof v === "string" && !!v);
  } catch {
    return [];
  }
}

export function isServiceToken(token: string): boolean {
  const accepted = [
    Deno.env.get("INGEST_TOKEN"),
    Deno.env.get("AGENT_HELPER_TOKEN"),
    ...secretKeys(),
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  ].filter((x): x is string => !!x);
  return accepted.some((t) => safeEqual(token, t));
}

export async function getUser(req: Request): Promise<User | null> {
  const token = bearer(req);
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  return error ? null : data.user;
}

/** Client that acts as the calling user, so row level security applies. */
export function userClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SB_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const hasApiKey = () => !!Deno.env.get("ANTHROPIC_API_KEY");

export const helperUrl = () => Deno.env.get("AGENT_HELPER_URL") ?? "http://host.docker.internal:8766";
export const helperTokenEdge = () =>
  Deno.env.get("AGENT_HELPER_TOKEN") ?? secretKeys()[0] ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

export const helper = (path: string, payload: unknown, timeoutMs?: number) =>
  callHelper(helperUrl(), helperTokenEdge(), path, payload, timeoutMs);

/** Anthropic API when ANTHROPIC_API_KEY is set, else Claude Code through the local agent helper. */
export function edgeLlm(): Llm {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  return ownerLlm(key ? anthropicLlm(key) : helperLlm(helperUrl(), helperTokenEdge()));
}

export const EMBED_MAX_CHARS = 1000;

// gte-small through Supabase's built-in AI session (384 dims, no external key).
// deno-lint-ignore no-explicit-any
let session: any = null;
export const embedEdge: Embed = async (texts: string[]) => {
  // deno-lint-ignore no-explicit-any
  if (!session) session = new (globalThis as any).Supabase.ai.Session("gte-small");
  const out: number[][] = [];
  for (const t of texts) {
    // Longer inputs exceed the edge worker memory limit (WORKER_LIMIT); gte-small reads 512 tokens at most anyway.
    const v = await session.run(t.slice(0, EMBED_MAX_CHARS), { mean_pool: true, normalize: true });
    out.push(Array.from(v as number[]));
  }
  return out;
};

/**
 * Embeddings through the `embed` function, so only that one worker ever loads the model.
 * Loading gte-small in several workers at once ran the local Docker VM (2 GB) out of memory.
 */
export const embedViaFunction: Embed = async (texts: string[]) => {
  // Local mode (no API key): the helper embeds on the Mac with the same gte-small model.
  if (!hasApiKey()) {
    try {
      const res = await helper("/embed", { texts }, 120000);
      if (Array.isArray(res.embeddings)) return res.embeddings;
    } catch {
      // helper down: fall back to the embed function
    }
  }
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 3) {
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/embed`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-wispr-token": helperTokenEdge() },
      body: JSON.stringify({ texts: texts.slice(i, i + 3) }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Embedding failed: ${body?.message ?? res.status}`);
    out.push(...body.embeddings);
  }
  return out;
};

export function edgePipelineContext(): PipelineContext {
  return {
    db: supabaseAdmin,
    llm: edgeLlm(),
    embed: embedViaFunction,
    appUrl: Deno.env.get("CRM_BASE_URL") || "http://localhost:5173",
    log: (m) => console.warn(m),
  };
}

export async function getSalesForUser(user: User) {
  const { data } = await supabaseAdmin.from("sales").select("*").eq("user_id", user.id).single();
  return data;
}
