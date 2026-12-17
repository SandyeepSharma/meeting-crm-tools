// Automatic sync after calls + notes email (T17). Run by launchd, systemd/cron or Task Scheduler, see schedule.ts.
//   node --experimental-strip-types scripts/auto/auto.ts <command> [--dry-run]
//   morning   read today's calendar through the Wispr connector (Haiku, read-only), store in calendar_watch
//   tick      every 5 min, no model call unless due: sync when a call ended 10+ min ago, then send pending notes emails
//   daily     fallback: one full sync, then pending notes emails
//   notes     only the pending notes emails
//   send --meeting N [--mode review|client|auto] [--resend] [--ignore-eligibility] [--dry-run]
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runClaude } from "../agent-helper/claudeCli.ts";
import { logFile } from "../agent-helper/platform.ts";
import { adminDb } from "../agent-helper/pipelineNode.ts";
import { cacheDir, helperBase, helperToken, supabaseEnv } from "../agent-helper/env.ts";
import { readCache, settingsFile } from "../wispr-sync/sync.ts";
import { STATE_DIR, pendingNotes, processReplies, sendNotes } from "./notesEmail.ts";

export const LOG_FILE = logFile("meeting-crm-auto.log");
const STATE_FILE = join(STATE_DIR, "state.json");
const LOCK_FILE = join(STATE_DIR, "lock");
const CAL_TOOLS = ["mcp__claude_ai_Wispr_Flow__list_upcoming_meetings", "mcp__claude_ai_Wispr_Flow__search_calendar_events"];
const args = process.argv.slice(2);
const cmd = args[0] ?? "tick";
const DRY = args.includes("--dry-run");
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);

const log = (m: string) => {
  const line = `${new Date().toISOString()} [${cmd}] ${m}`;
  process.stdout.write(`${line}\n`);
};

type State = { calendar_connected?: boolean; last_morning?: string; last_sync_at?: string };
const readState = (): State => {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
};
const writeState = (s: State) => {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify({ ...readState(), ...s }, null, 2));
};

/** One heavy job at a time (8GB Mac). A stale lock (dead pid or older than 2h) is taken over. */
function takeLock(): boolean {
  mkdirSync(STATE_DIR, { recursive: true });
  if (existsSync(LOCK_FILE)) {
    try {
      const { pid, at } = JSON.parse(readFileSync(LOCK_FILE, "utf8"));
      let alive = true;
      try {
        process.kill(pid, 0);
      } catch {
        alive = false;
      }
      if (alive && Date.now() - at < 2 * 3600000) return false;
    } catch {
      /* corrupt lock: take it */
    }
  }
  writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, at: Date.now() }));
  return true;
}
const dropLock = () => {
  try {
    unlinkSync(LOCK_FILE);
  } catch {
    /* already gone */
  }
};

async function up(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}
const helperHealth = async () => {
  try {
    const r = await fetch(`${helperBase()}/health`, { signal: AbortSignal.timeout(3000) });
    return (await r.json()) as { queue: number[]; working: number | null; syncing: number | null };
  } catch {
    return null;
  }
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask the agent helper for a sync (it also queues the meeting pipeline) and wait for it to finish. */
async function runSync(reason: string): Promise<boolean> {
  const h = await helperHealth();
  if (!h) return log("agent helper is not running, skipped"), false;
  if (h.working != null || h.queue.length || h.syncing != null) return log("helper busy, will try next tick"), false;
  if (DRY) return log(`dry run: would sync (${reason})`), false;
  const db = adminDb();
  const res = await fetch(`${helperBase()}/sync`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-wispr-token": helperToken() },
    body: "{}",
  });
  const body: any = await res.json();
  if (!res.ok) return log(`sync request failed: ${body?.error ?? res.status}`), false;
  log(`sync ${body.run_id} started (${reason})`);
  await db.from("sync_runs").insert({ source: "auto-sync", finished_at: new Date().toISOString(), log: `Started sync ${body.run_id}: ${reason}` });
  for (let i = 0; i < 150; i++) {
    await sleep(10000);
    const { data } = await db.from("sync_runs").select("finished_at, meetings_new").eq("id", body.run_id).single();
    if (data?.finished_at) {
      log(`sync ${body.run_id} finished, ${data.meetings_new ?? 0} new`);
      writeState({ last_sync_at: new Date().toISOString() });
      return true;
    }
  }
  log(`sync ${body.run_id} still running after 25 min, leaving it`);
  return true;
}

async function notesStep() {
  const db = adminDb();
  try {
    await processReplies(log, DRY);
  } catch (e) {
    log(`reply check failed: ${e instanceof Error ? e.message : e}`);
  }
  const p = await pendingNotes(db);
  if (!p.ids.length) return;
  if (!(await helperHealth())) return log("agent helper is not running, notes emails wait");
  for (const id of p.ids) {
    if (DRY) {
      log(`dry run: would send ${p.mode} notes email for meeting ${id}`);
      continue;
    }
    try {
      const r = await sendNotes({ meetingId: id, mode: p.mode!, log });
      log(`meeting ${id}: ${JSON.stringify(r)}`);
      if (r.sent) await db.from("sync_runs").insert({ source: "auto-email", finished_at: new Date().toISOString(), meetings_seen: 1, log: `meeting ${id}: ${p.mode} notes email sent to ${r.to?.join(", ")}` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log(`meeting ${id}: notes email FAILED ${msg}`);
      await db.from("sync_runs").insert({ source: "auto-email", finished_at: new Date().toISOString(), meetings_seen: 1, errors: [{ error: msg }], log: `meeting ${id}: notes email failed` });
    }
  }
}

// ---------- morning: today's calendar ----------

const pickStr = (o: any, ...keys: string[]) => {
  for (const k of keys) {
    const v = o?.[k];
    if (typeof v === "string" && v) return v;
    if (v && typeof v === "object" && (v.dateTime || v.date)) return String(v.dateTime ?? v.date);
  }
  return null;
};

async function morning() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);
  const dir = join(cacheDir(), "raw", `calendar-${start.toISOString().slice(0, 10)}`);
  const prompt = `Call mcp__claude_ai_Wispr_Flow__search_calendar_events with {"since": "${start.toISOString()}", "until": "${end.toISOString()}"}.
If the response has has_more true, call it again with "cursor" set to next_cursor until has_more is false.
Then call mcp__claude_ai_Wispr_Flow__list_upcoming_meetings with no arguments. Then reply DONE. Do not summarise.`;
  if (DRY) return log(`dry run: would read the calendar for ${start.toDateString()} into ${dir}`);
  await runClaude({
    prompt,
    model: process.env.WISPR_SYNC_MODEL || "haiku",
    agent: true,
    systemPrompt: "You are a data sync worker. Call the tools exactly as instructed. When done, reply with the single word DONE.",
    args: ["--settings", settingsFile(dir), "--allowedTools", CAL_TOOLS.join(","), "--disallowedTools", "Bash,Write,Edit,WebFetch,WebSearch"],
    timeoutMs: 300000,
  });
  const cached = readCache(dir).filter((c) => ["search_calendar_events", "list_upcoming_meetings"].includes(c.tool));
  const connected = cached.some((c) => c.response?.calendar_connected !== false);
  const events = new Map<string, any>();
  for (const c of cached) for (const e of c.response?.events ?? []) {
    const id = pickStr(e, "id", "event_id", "calendar_event_id", "calendar_id", "ical_uid");
    const endAt = pickStr(e, "end", "end_time", "ends_at", "end_at");
    if (id && endAt) events.set(id, { external_id: id, title: pickStr(e, "title", "summary", "name"), starts_at: pickStr(e, "start", "start_time", "starts_at", "start_at"), ends_at: endAt });
  }
  const db = adminDb();
  if (events.size) await db.from("calendar_watch").upsert([...events.values()], { onConflict: "external_id", ignoreDuplicates: true });
  writeState({ calendar_connected: connected, last_morning: new Date().toISOString() });
  const note = connected ? `${events.size} events today` : "Wispr has no calendar connected, falling back to timed syncs (turn on Wispr's calendar in the Wispr Flow app)";
  log(note);
  await db.from("sync_runs").insert({ source: "auto-calendar", finished_at: new Date().toISOString(), meetings_seen: events.size, log: note });
}

// ---------- tick ----------

async function tick() {
  const db = adminDb();
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const { data: due = [] } = await db
    .from("calendar_watch")
    .select("id, external_id, title, starts_at, ends_at, attempts, last_attempt_at")
    .is("synced_at", null)
    .lt("attempts", 2)
    .lte("ends_at", iso(now - 10 * 60000))
    .gte("ends_at", iso(now - 12 * 3600000));
  const ready = (due ?? []).filter((r: any) => !r.last_attempt_at || Date.parse(r.last_attempt_at) <= now - 30 * 60000);

  let reason: string | null = ready.length ? `call ended: ${ready.map((r: any) => r.title).join(", ")}` : null;
  const st = readState();
  const hour = new Date().getHours();
  if (!reason && st.calendar_connected === false && hour >= 8 && hour < 22 && (!st.last_sync_at || Date.parse(st.last_sync_at) < now - 3 * 3600000)) {
    reason = "no Wispr calendar, timed sync every 3 hours";
  }
  if (reason) {
    const ok = await runSync(reason);
    if (ok) {
      for (const r of ready as any[]) {
        const from = iso(Date.parse(r.starts_at ?? r.ends_at) - 15 * 60000);
        const to = iso(Date.parse(r.ends_at) + 30 * 60000);
        const { data: hit = [] } = await db.from("meetings").select("id").or(`calendar_event_id.eq.${r.external_id},and(started_at.gte.${from},started_at.lte.${to})`).limit(1);
        if ((hit ?? []).length) await db.from("calendar_watch").update({ synced_at: iso(now) }).eq("id", r.id);
        else await db.from("calendar_watch").update({ attempts: r.attempts + 1, last_attempt_at: iso(now) }).eq("id", r.id);
      }
    }
  }
  await notesStep();
}

// ---------- main ----------

async function main() {
  if (cmd === "send") {
    const id = Number(val("--meeting"));
    if (!id) throw new Error("--meeting N required");
    const r = await sendNotes({
      meetingId: id,
      mode: (val("--mode") as any) ?? "review",
      resend: args.includes("--resend"),
      ignoreEligibility: args.includes("--ignore-eligibility"),
      dryRun: DRY,
      log,
    });
    return log(JSON.stringify(r));
  }
  if (!(await up(`${supabaseEnv().url}/auth/v1/health`))) return log("Supabase is not running, skipped");
  if (!takeLock()) return log("another auto job is running, skipped");
  try {
    if (cmd === "morning") await morning();
    else if (cmd === "daily") {
      await runSync("daily fallback");
      await notesStep();
    } else if (cmd === "notes") await notesStep();
    else await tick();
  } finally {
    dropLock();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e) => {
    log(`ERROR ${e instanceof Error ? e.stack ?? e.message : e}`);
    process.exitCode = 1;
  });
}
