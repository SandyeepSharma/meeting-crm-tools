// Wispr Flow sync (PRD 10.2, mode 1: agent sync).
// Runs Claude Code headless with only the Wispr read tools allowed. A PostToolUse hook (hook.mjs)
// saves every raw tool response to cache/raw/<run>/, so transcripts are never re-typed by the model.
// This script then rebuilds each meeting from the cache, posts it to the `ingest-meeting` edge
// function and records a sync_runs row.
//
//   node --experimental-strip-types scripts/wispr-sync/sync.ts [--since 2026-11-08] [--limit 2] [--ids a,b] [--no-process]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runClaude } from "../agent-helper/claudeCli.ts";
import { adminDb } from "../agent-helper/pipelineNode.ts";
import { cacheDir, ingestToken, supabaseEnv } from "../agent-helper/env.ts";

const HERE = resolve(fileURLToPath(import.meta.url), "..");
const SYNC_MODEL = process.env.WISPR_SYNC_MODEL || "haiku";

export const WISPR_READ_TOOLS = [
  "mcp__claude_ai_Wispr_Flow__search_meetings",
  "mcp__claude_ai_Wispr_Flow__get_meeting",
  "mcp__claude_ai_Wispr_Flow__get_meeting_participants_enriched",
  "mcp__claude_ai_Wispr_Flow__list_folders",
  "mcp__claude_ai_Wispr_Flow__list_upcoming_meetings",
  "mcp__claude_ai_Wispr_Flow__resolve_share_link",
];

type Json = any;
type Cached = { tool: string; input: Json; response: Json; file: string };

// ---------- cache helpers ----------

export function settingsFile(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "hook-settings.json");
  // The cache folder goes as an argument, not an env prefix, so the same line works in sh (macOS, Linux)
  // and in the shell Claude Code uses for hooks on Windows. Forward slashes and double quotes suit both.
  const q = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  const cmd = `${q(process.execPath)} ${q(join(HERE, "hook.mjs"))} ${q(dir)}`;
  writeFileSync(
    file,
    JSON.stringify({ hooks: { PostToolUse: [{ matcher: "mcp__claude_ai_Wispr_Flow__.*", hooks: [{ type: "command", command: cmd }] }] } }),
  );
  return file;
}

/** MCP tool responses arrive as a string, a list of content blocks or an object. Return the JSON inside. */
export function toolJson(response: Json): Json {
  if (response == null) return null;
  if (typeof response === "string") {
    try {
      return toolJson(JSON.parse(response));
    } catch {
      return { text: response };
    }
  }
  if (Array.isArray(response)) {
    const texts = response.filter((b) => b && b.type === "text" && typeof b.text === "string").map((b) => b.text);
    if (texts.length) return toolJson(texts.join(""));
    return response;
  }
  if (typeof response === "object" && Array.isArray(response.content) && response.content.every((b: Json) => b?.type)) {
    return toolJson(response.content);
  }
  if (typeof response === "object" && typeof response.structuredContent === "object") return response.structuredContent;
  return response;
}

export function readCache(dir: string): Cached[] {
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "hook-settings.json").sort();
  } catch {
    return [];
  }
  return files.map((f) => {
    const raw = JSON.parse(readFileSync(join(dir, f), "utf8"));
    return { tool: raw.tool, input: raw.input, response: toolJson(raw.response), file: f };
  });
}

// ---------- meeting assembly ----------

// Wispr wraps each transcript page in <<<...>>> lines and ends a cut page with
// "(...truncated, 9626 chars remaining; continue with view_transcript.start_char=40000...)".
const WRAP_START = /^\s*<<<[^\n]*>>>[ \t]*\n?/;
const WRAP_END = /\n?<<<END TRANSCRIPT>>>\s*$/;
const TRUNC_MARKER = /\n*(?:\(\.\.\.truncated[^)]*\)|\[[^\]\n]*(?:truncat|continu)[^\]\n]*\])\s*$/i;

/** Strip Wispr's wrapper lines and truncation marker; return the page body and the next offset, if any. */
export function cleanPage(text: string): { body: string; next: number | null } {
  let body = (text ?? "").replace(WRAP_START, "").replace(WRAP_END, "");
  const m = body.match(TRUNC_MARKER);
  const next = m ? Number(m[0].match(/start_char\D{0,5}(\d+)/)?.[1] ?? NaN) : NaN;
  body = body.replace(TRUNC_MARKER, "");
  return { body, next: Number.isFinite(next) ? next : null };
}

/** The next start_char named in a truncation marker, or null when the text is complete. */
export const nextOffset = (text: string) => cleanPage(text).next;

const pick = (o: Json, ...keys: string[]) => {
  for (const k of keys) {
    const v = k.split(".").reduce((x: Json, p) => (x == null ? x : x[p]), o);
    if (v != null && v !== "") return v;
  }
  return null;
};

export type AssembledMeeting = {
  payload: Json;
  complete: boolean;
  next_start: number | null;
};

/** Build the ingest payload for one meeting from all cached get_meeting pages and participants. */
export function assembleMeeting(meetingId: string, cached: Cached[]): AssembledMeeting | null {
  const pages = cached.filter((c) => c.tool === "get_meeting" && c.input?.meeting_id === meetingId && c.response);
  if (!pages.length) return null;
  const meta = pages[0].response.meeting ?? pages[0].response;
  // transcript pages ordered by start_char, overlapping ranges merged
  const byStart = new Map<number, string>();
  for (const p of pages) {
    const r = p.response.meeting ?? p.response;
    const t = pick(r, "transcript.text", "transcript");
    if (typeof t !== "string") continue;
    const start = Number(p.input?.view_transcript?.start_char ?? 0);
    byStart.set(start, t);
  }
  let transcript = "";
  let complete = byStart.size === 0;
  let next: number | null = null;
  for (const start of [...byStart.keys()].sort((a, b) => a - b)) {
    if (start > transcript.length) break; // gap: stop here, ask for the rest
    const page = cleanPage(byStart.get(start)!);
    transcript = transcript.slice(0, start) + page.body;
    next = page.next;
    complete = next == null;
  }
  if (!complete && next == null) next = transcript.length;

  const parts = cached.filter((c) => c.tool === "get_meeting_participants_enriched" && c.input?.meeting_id === meetingId).pop();
  const pList: Json[] = pick(parts?.response, "participants") ?? [];
  const attendees: Json[] = pick(meta, "attendees") ?? [];
  const participants = (pList.length ? pList : attendees).map((p: Json) => ({
    name: pick(p, "name", "display_name", "email") ?? "Unknown",
    email: (pick(p, "emails.0", "email") as string | null) ?? null,
    speaker_label: pick(p, "speaker_label", "speaker", "name") ?? null,
    role: pick(p, "role") ?? "attendee",
    spoke: !!pick(p, "spoke"),
    linkedin: null,
    title: null,
    company: null,
  }));

  const folders = (pick(meta, "folders") ?? []).map((f: Json) => ({ id: String(f.id), name: f.name }));
  const content = pick(meta, "content", "notes", "content.text");
  return {
    complete,
    next_start: complete ? null : next,
    payload: {
      external_id: meetingId,
      title: pick(meta, "title", "name") ?? "Untitled meeting",
      started_at: pick(meta, "start_time", "started_at", "start", "starts_at"),
      ended_at: pick(meta, "end_time", "ended_at", "end", "ends_at"),
      share_link: pick(meta, "share_link"),
      folders,
      wispr_summary_md: typeof pick(meta, "summary") === "string" ? pick(meta, "summary") : pick(meta, "summary.text", "summary.markdown"),
      wispr_notes_md: typeof content === "string" && content.trim() ? cleanPage(content).body : null,
      transcript_text: transcript || null,
      participants,
      attendees: attendees.map((a: Json) => ({ name: pick(a, "name", "display_name"), email: pick(a, "email", "emails.0"), response: pick(a, "response"), organizer: !!pick(a, "organizer") })),
      calendar_event_id: pick(meta, "calendar_id", "calendar_event_id"),
      history_locked: !!pick(meta, "history_locked"),
    },
  };
}

/** Meetings listed by search_meetings in the cache. */
export function listedMeetings(cached: Cached[]): Json[] {
  const out = new Map<string, Json>();
  for (const c of cached.filter((x) => x.tool === "search_meetings")) {
    const items: Json[] = pick(c.response, "meetings", "results", "items") ?? (Array.isArray(c.response) ? c.response : []);
    for (const m of items) if (m?.id) out.set(String(m.id), m);
  }
  return [...out.values()];
}

/** Wispr folders from cached list_folders responses (T24). Tolerates a bare list or {folders|items|results: [...]}. */
export function listedFolders(cached: Cached[]): { external_id: string; name: string; color: string | null }[] {
  const out = new Map<string, { external_id: string; name: string; color: string | null }>();
  for (const c of cached.filter((x) => x.tool === "list_folders")) {
    const items: Json[] = pick(c.response, "folders", "items", "results") ?? (Array.isArray(c.response) ? c.response : []);
    for (const f of items) {
      const id = pick(f, "id", "folder_id");
      const name = pick(f, "name", "title");
      if (id == null || typeof name !== "string" || !name.trim()) continue;
      const color = pick(f, "color");
      out.set(String(id), { external_id: String(id), name: name.trim(), color: typeof color === "string" ? color : null });
    }
  }
  return [...out.values()];
}

// ---------- agent calls ----------

async function agent(dir: string, prompt: string, log: (m: string) => void) {
  const t0 = Date.now();
  const out = await runClaude({
    prompt,
    model: SYNC_MODEL,
    agent: true,
    systemPrompt:
      "You are a data sync worker. Call the Wispr Flow tools exactly as instructed, with the exact arguments given. Do not summarise or analyse content. When done, reply with the single word DONE.",
    args: ["--settings", settingsFile(dir), "--allowedTools", WISPR_READ_TOOLS.join(","), "--disallowedTools", "Bash,Write,Edit,WebFetch,WebSearch"],
    timeoutMs: 900000,
  });
  log(`agent ${SYNC_MODEL} ${Math.round((Date.now() - t0) / 1000)}s $${(out.total_cost_usd ?? 0).toFixed(4)}`);
  return out;
}

const listPrompt = (since: string, until: string) => `Call mcp__claude_ai_Wispr_Flow__search_meetings with {"since": "${since}", "until": "${until}", "sort": "start", "limit": 200}.
If the response has has_more true, call it again with the same arguments plus "cursor" set to next_cursor, until has_more is false.
Then reply DONE.`;

const foldersPrompt = `Call mcp__claude_ai_Wispr_Flow__list_folders with {}. If the response has has_more true, call it again with the same arguments plus "cursor" set to next_cursor, until has_more is false.
Then reply DONE.`;

/** Read the Wispr folders (read-only) and upsert them into the local folders table by external id. Never writes to Wispr. */
export async function syncFolders(db: any, dir: string, log: (m: string) => void): Promise<number> {
  await agent(dir, foldersPrompt, log);
  const folders = listedFolders(readCache(dir));
  for (const f of folders) {
    // keep a local colour when Wispr has none
    const row: Json = { external_id: f.external_id, name: f.name };
    if (f.color) row.color = f.color;
    const { error } = await db.from("folders").upsert(row, { onConflict: "external_id" });
    if (error) throw new Error(`folder upsert failed: ${error.message}`);
  }
  log(`${folders.length} Wispr folders imported`);
  return folders.length;
}

const fetchPrompt = (id: string, start: number, withParticipants: boolean) => `For meeting_id "${id}":
1. Call mcp__claude_ai_Wispr_Flow__get_meeting with {"meeting_id": "${id}", "view_transcript": {"start_char": ${start}, "char_limit": 40000}, "view_content": {"start_char": 0, "char_limit": 40000}}.
2. If the transcript ends with a truncation marker that names a continuation offset, call get_meeting again with {"meeting_id": "${id}", "view_transcript": {"start_char": <that exact offset>, "char_limit": 40000}}. Repeat until the transcript is not truncated.
${withParticipants ? `3. Call mcp__claude_ai_Wispr_Flow__get_meeting_participants_enriched with {"meeting_id": "${id}"}.\n` : ""}Then reply DONE. Do not repeat or summarise any content.`;

// ---------- run ----------

export type SyncOptions = {
  since?: string;
  limit?: number;
  ids?: string[];
  process?: boolean;
  /** Only import the Wispr folders, no meetings. */
  foldersOnly?: boolean;
  runId?: number;
  log?: (m: string) => void;
};

export async function runSync(opts: SyncOptions = {}) {
  const lines: string[] = [];
  const log = (m: string) => {
    const line = `${new Date().toISOString().slice(11, 19)} ${m}`;
    lines.push(line);
    (opts.log ?? ((m: string) => process.stdout.write(`${m}\n`)))(line);
  };
  const db = adminDb();
  let runId = opts.runId;
  if (!runId) {
    const { data, error } = await db.from("sync_runs").insert({ source: "wispr-agent" }).select("id").single();
    if (error) throw new Error(`sync_runs insert failed: ${error.message}`);
    runId = data.id as number;
  }
  const dir = join(cacheDir(), "raw", `run-${runId}`);
  mkdirSync(dir, { recursive: true });
  const errors: Json[] = [];
  let seen = 0;
  let created = 0;
  let privateCount = 0;
  let queued = 0;

  try {
    // Folders are app-only (the user, 2026-12-10): import from Wispr only when asked with --folders-only.
    if (opts.foldersOnly) {
      try {
        await syncFolders(db, dir, log);
      } catch (e) {
        errors.push({ folders: e instanceof Error ? e.message : String(e) });
        log(`folder import failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (opts.foldersOnly) return { run_id: runId, seen, created, private: privateCount, queued, errors };
    let since = opts.since;
    if (!since) {
      const { data } = await db.from("sync_runs").select("started_at").not("finished_at", "is", null).eq("source", "wispr-agent").order("id", { ascending: false }).limit(1);
      const last = data?.[0]?.started_at ? Date.parse(data[0].started_at) - 86400000 : 0;
      since = new Date(Math.max(last, Date.now() - 30 * 86400000)).toISOString();
    }
    const until = new Date().toISOString();

    let targets: Json[];
    if (opts.ids?.length) {
      targets = opts.ids.map((id) => ({ id }));
    } else {
      log(`listing meetings since ${since}`);
      await agent(dir, listPrompt(since, until), log);
      targets = listedMeetings(readCache(dir));
    }
    seen = targets.length;
    const usable = targets.filter((m) => !m.history_locked && m.shared !== true);
    log(`${targets.length} meetings listed, ${usable.length} readable`);
    const batch = opts.limit ? usable.slice(0, opts.limit) : usable;

    const { url } = supabaseEnv();
    for (const m of batch) {
      const id = String(m.id);
      try {
        let start = 0;
        let assembled: AssembledMeeting | null = null;
        for (let round = 0; round < 4; round++) {
          await agent(dir, fetchPrompt(id, start, round === 0), log);
          assembled = assembleMeeting(id, readCache(dir));
          if (!assembled || assembled.complete || assembled.next_start == null || assembled.next_start <= start) break;
          start = assembled.next_start;
          log(`${id}: transcript continues at ${start}`);
        }
        if (!assembled) throw new Error("get_meeting returned nothing");
        if (!assembled.complete) log(`${id}: transcript may be incomplete`);
        const payload = { ...assembled.payload, process: opts.process !== false };
        const res = await fetch(`${url}/functions/v1/ingest-meeting`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-wispr-token": ingestToken() },
          body: JSON.stringify(payload),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(`ingest failed: ${body?.message ?? res.status}`);
        if (body.created) created++;
        if (body.is_private) privateCount++;
        if (body.queued) queued++;
        log(
          `${id}: ${payload.title} -> meeting ${body.meeting_id}${body.created ? " (new)" : ""}, ${payload.transcript_text?.length ?? 0} chars${body.is_private ? ", private" : ""}${body.queued ? ", queued" : body.queue_error ? `, not queued: ${body.queue_error}` : ""}`,
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push({ meeting: id, error: msg });
        log(`${id}: ERROR ${msg}`);
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    errors.push({ error: msg });
    log(`sync failed: ${msg}`);
  } finally {
    await db
      .from("sync_runs")
      .update({
        finished_at: new Date().toISOString(),
        meetings_seen: seen,
        meetings_new: created,
        errors: errors.length ? errors : null,
        log: lines.join("\n"),
      })
      .eq("id", runId);
  }
  return { run_id: runId, seen, created, private: privateCount, queued, errors };
}

// CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const val = (k: string) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const result = await runSync({
    since: val("--since"),
    limit: val("--limit") ? Number(val("--limit")) : undefined,
    ids: val("--ids")?.split(",").filter(Boolean),
    process: !args.includes("--no-process"),
    foldersOnly: args.includes("--folders-only"),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
