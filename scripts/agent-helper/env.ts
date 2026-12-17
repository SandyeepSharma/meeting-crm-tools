// Local configuration for Node scripts (agent helper, Wispr sync).
// Keys come from `npx supabase status -o json` (never printed) unless set in the environment.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { shimOpts } from "./platform.ts";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

let cached: { url: string; serviceKey: string; secretKey: string; anonKey: string } | null = null;

export function supabaseEnv() {
  if (cached) return cached;
  let url = process.env.SUPABASE_URL;
  let serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let secretKey = process.env.SUPABASE_SECRET_KEY;
  let anonKey = process.env.SUPABASE_ANON_KEY;
  // A remote database (e.g. the owner's server over Tailscale): .supabase-remote.json in the repo
  // root, {url, serviceKey, secretKey, anonKey}. Gitignored, never printed.
  const remoteFile = join(REPO_ROOT, ".supabase-remote.json");
  if ((!url || !serviceKey || !secretKey || !anonKey) && existsSync(remoteFile)) {
    const r = JSON.parse(readFileSync(remoteFile, "utf8"));
    url ||= r.url;
    serviceKey ||= r.serviceKey;
    secretKey ||= r.secretKey;
    anonKey ||= r.anonKey;
  }
  if (!url || !serviceKey || !secretKey || !anonKey) {
    const raw = execFileSync("npx", ["supabase", "status", "-o", "json"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      ...shimOpts,
    });
    const s = JSON.parse(raw.slice(raw.indexOf("{")));
    url ||= s.API_URL;
    serviceKey ||= s.SERVICE_ROLE_KEY;
    secretKey ||= s.SECRET_KEY;
    anonKey ||= s.ANON_KEY;
  }
  cached = { url: url!, serviceKey: serviceKey!, secretKey: secretKey!, anonKey: anonKey! };
  return cached;
}

/**
 * Shared token between the edge functions and the local scripts.
 * AGENT_HELPER_TOKEN / INGEST_TOKEN when set, else the local stack's secret key (sb_secret_...),
 * which edge functions also see in SUPABASE_SECRET_KEYS. No extra secret file is needed locally.
 * Sent in the `x-wispr-token` header (the API gateway rewrites Authorization for sb_secret keys).
 */
export const helperToken = () => process.env.AGENT_HELPER_TOKEN || supabaseEnv().secretKey;
export const ingestToken = () => process.env.INGEST_TOKEN || supabaseEnv().secretKey;

export const APP_URL = process.env.CRM_BASE_URL || "http://localhost:5173";
export const HELPER_PORT = Number(process.env.AGENT_HELPER_PORT || 8766);
/** Where local scripts reach the helper: its bind address (AGENT_HELPER_HOST) when it is not 0.0.0.0. */
export const helperBase = () => {
  const h = process.env.AGENT_HELPER_HOST;
  return `http://${h && h !== "0.0.0.0" ? h : "127.0.0.1"}:${HELPER_PORT}`;
};

export const cacheDir = () => join(REPO_ROOT, "scripts/wispr-sync/cache");
