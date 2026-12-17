// Client notes email (T17 part B). Builds the same notes as "Share with client", renders a PDF with
// headless Chrome, stores it in the private `client-notes` bucket, and sends through Composio from the
// work Gmail. Review mode (default) only ever mails the user; auto mode (default OFF) mails the client.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { IS_MAC, IS_WIN, which } from "../agent-helper/platform.ts";
import { createClient } from "@supabase/supabase-js";
import { build } from "esbuild";
import { runClaude } from "../agent-helper/claudeCli.ts";
import { adminDb } from "../agent-helper/pipelineNode.ts";
import { APP_URL, REPO_ROOT, cacheDir, supabaseEnv } from "../agent-helper/env.ts";
import { readCache, settingsFile } from "../wispr-sync/sync.ts";
import { fetchReviewReplies, sendGmail, WORK_EMAIL } from "./composio.ts";
import { ownerConfig } from "./owner.ts";

export const REVIEW_TO = ownerConfig().reviewEmail; // your own address: review copies only ever go here
export const TEAM_CC = ownerConfig().teamCc; // optional, empty by default
export const STATE_DIR = join(REPO_ROOT, "scripts/auto/state");
const BUCKET = "client-notes";

/**
 * Default email wording. {name} is the client's first name(s); {their_tasks} and {my_tasks} are bullet lists of the
 * promises from each side, written for the user to sign. Editable in Settings (wispr.notesEmail.template).
 */
export const DEFAULT_TEMPLATE = `Hi {name},

Thanks for joining the call today. Here is a quick recap of what we agreed.

What you'll do:
{their_tasks}

What I'll do:
{my_tasks}

The full notes are in the attached PDF. Reply if anything needs changing or if you have questions.

Best,
[Your name]`;

type TaskLike = { text: string; direction: string; status?: string | null; due_date?: string | null };

/** "Lalitha will share the brochures" -> "- Share the brochures (by 12 Dec)". Keeps the text when it has no owner prefix. */
export function taskBullet(t: TaskLike): string {
  let text = t.text.trim().replace(/^(?:you|i|[\p{Lu}][\p{L}.'-]*(?: [\p{Lu}][\p{L}.'-]*){0,2}) (?:will|to|shall|is going to|are going to) /iu, "");
  text = text.charAt(0).toUpperCase() + text.slice(1);
  text = text.replace(/[.\s]+$/, "");
  const due = t.due_date ? ` (by ${new Date(t.due_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })})` : "";
  return `- ${text}${due}`;
}

/** Fill {name}, {their_tasks} and {my_tasks}. Tasks that were dropped are left out. */
export function fillTemplate(template: string, firstNames: string, tasks: TaskLike[]): string {
  const live = tasks.filter((t) => !t.status || t.status === "open" || t.status === "done");
  const list = (dir: string, none: string) => {
    const items = live.filter((t) => t.direction === dir).map(taskBullet);
    return items.length ? items.join("\n") : `- ${none}`;
  };
  return template
    .replace(/\{name\}/g, firstNames)
    .replace(/\{their_tasks\}/g, list("they_owe", "Nothing specific for now."))
    .replace(/\{my_tasks\}/g, list("i_owe", "Nothing new for now."));
}

/** clientSending is separate from auto mode: while it is off, only review emails to your own address ever go out. */
export type NotesSettings = { review: boolean; auto: boolean; clientSending: boolean; template: string };
export type Json = any;

export async function notesSettings(db = adminDb()): Promise<NotesSettings> {
  const { data } = await db.from("configuration").select("config").eq("id", 1).maybeSingle();
  const n = data?.config?.wispr?.notesEmail ?? {};
  return {
    review: n.review ?? true,
    auto: n.auto === true,
    clientSending: n.clientSending === true,
    template: typeof n.template === "string" && n.template.trim() ? n.template : DEFAULT_TEMPLATE,
  };
}

const emailOf = (c: Json): string | null => {
  const list = Array.isArray(c?.email_jsonb) ? c.email_jsonb : [];
  const e = list.map((x: Json) => (typeof x === "string" ? x : x?.email)).find((x: unknown) => typeof x === "string" && x.includes("@"));
  return e ?? null;
};

export type Client = { name: string; email: string | null; participantId: number; contactId: number | null };
export type Eligibility = { ok: boolean; reason?: string; clients: Client[]; clientNames: string[] };

const mine = new Set([WORK_EMAIL, REVIEW_TO, TEAM_CC]);

/** Not private, a real client meeting, at least one named external participant. Email lookup: participant, then linked contact. */
export async function eligibility(db: ReturnType<typeof adminDb>, meetingId: number): Promise<Eligibility> {
  const { data: m } = await db.from("meetings").select("id, is_private, meeting_type, status").eq("id", meetingId).single();
  const none = (reason: string): Eligibility => ({ ok: false, reason, clients: [], clientNames: [] });
  if (!m) return none("meeting not found");
  if (m.is_private) return none("private meeting");
  if (m.status !== "ready") return none(`status is ${m.status}`);
  if (["internal", "personal"].includes(m.meeting_type ?? "")) return none(`${m.meeting_type} meeting`);
  const { data: parts = [] } = await db.from("meeting_participants").select("id, display_name, role, email, contact_id, sales_id").eq("meeting_id", meetingId);
  const ids = (parts ?? []).map((p: Json) => p.contact_id).filter(Boolean);
  const { data: contacts = [] } = ids.length ? await db.from("contacts").select("id, email_jsonb, relationship_type").in("id", ids) : { data: [] };
  const byId = new Map((contacts ?? []).map((c: Json) => [c.id, c]));
  const clients: Client[] = [];
  for (const p of parts ?? []) {
    if (p.sales_id || ["self", "mentioned"].includes(p.role) || /^speaker \d+$/i.test(p.display_name)) continue;
    const c: Json = byId.get(p.contact_id);
    if (c?.relationship_type === "team") continue;
    const email = (p.email as string | null) || emailOf(c);
    clients.push({ name: p.display_name, email: email && !mine.has(email.toLowerCase()) ? email : null, participantId: p.id, contactId: p.contact_id ?? null });
  }
  const clientNames = clients.map((c) => c.name);
  if (!clients.length) return { ok: false, reason: "no external participant", clients, clientNames };
  return { ok: true, clients, clientNames };
}

/** Third in the lookup order: calendar attendees from Wispr (get_meeting_participants_enriched), read-only, Haiku. */
async function wisprEmails(db: ReturnType<typeof adminDb>, meetingId: number, log: (m: string) => void): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const { data: m } = await db.from("meetings").select("external_id, source").eq("id", meetingId).single();
  if (!m?.external_id || m.source !== "wispr") return out;
  const dir = join(cacheDir(), "raw", `emails-${meetingId}`);
  try {
    await runClaude({
      prompt: `Call mcp__claude_ai_Wispr_Flow__get_meeting_participants_enriched with {"meeting_id": "${m.external_id}"}. Then reply DONE.`,
      model: process.env.WISPR_SYNC_MODEL || "haiku",
      agent: true,
      systemPrompt: "You are a data sync worker. Call the tool exactly as instructed. When done, reply with the single word DONE.",
      args: ["--settings", settingsFile(dir), "--allowedTools", "mcp__claude_ai_Wispr_Flow__get_meeting_participants_enriched", "--disallowedTools", "Bash,Write,Edit,WebFetch,WebSearch"],
      timeoutMs: 180000,
    });
    for (const c of readCache(dir).filter((x) => x.tool === "get_meeting_participants_enriched")) {
      for (const p of c.response?.participants ?? []) {
        const e = [...(p.emails ?? []), p.email].find((x: unknown) => typeof x === "string" && x.includes("@"));
        const name = p.name ?? p.display_name;
        if (e && name) out.set(String(name).toLowerCase(), e);
      }
    }
  } catch (e) {
    log(`meeting ${meetingId}: Wispr email lookup failed: ${e instanceof Error ? e.message : e}`);
  }
  return out;
}

/** Remember an address on the participant and on the linked contact. */
export async function saveClientEmail(db: ReturnType<typeof adminDb>, c: Client, email: string) {
  await db.from("meeting_participants").update({ email }).eq("id", c.participantId);
  if (c.contactId) {
    const { data: ct } = await db.from("contacts").select("email_jsonb").eq("id", c.contactId).single();
    const list: Json[] = Array.isArray(ct?.email_jsonb) ? ct.email_jsonb : [];
    if (!list.some((x) => (x?.email ?? x) === email)) await db.from("contacts").update({ email_jsonb: [...list, { email, type: "Work" }] }).eq("id", c.contactId);
  }
  c.email = email;
}

// ---------- rendering ----------

async function loadRenderer() {
  mkdirSync(STATE_DIR, { recursive: true });
  const out = join(STATE_DIR, "renderNotes.cjs");
  await build({
    entryPoints: [join(REPO_ROOT, "scripts/auto/renderNotes.tsx")],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    logLevel: "silent",
  });
  const { createRequire } = await import("node:module");
  const req = createRequire(import.meta.url);
  delete req.cache?.[out];
  return req(out).renderNotes as (n: Json) => { pdfHtml: string; emailSheet: string; css: string };
}

function chromeBin() {
  if (process.env.CHROME) return process.env.CHROME;
  // Playwright's browser cache: PLAYWRIGHT_BROWSERS_PATH, else the per-OS default.
  const base =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (IS_MAC
      ? join(homedir(), "Library/Caches/ms-playwright")
      : IS_WIN
        ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "ms-playwright")
        : join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ms-playwright"));
  const exe = IS_WIN ? "chrome-headless-shell.exe" : "chrome-headless-shell";
  const dirs = existsSync(base) ? readdirSync(base).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse() : [];
  for (const d of dirs) {
    for (const sub of ["chrome-headless-shell-mac-arm64", "chrome-headless-shell-mac-x64", "chrome-headless-shell-linux64", "chrome-headless-shell-linux-arm64", "chrome-headless-shell-win64"]) {
      const p = join(base, d, sub, exe);
      if (existsSync(p)) return p;
    }
  }
  // An installed Chrome or Edge prints PDFs the same way.
  const installed = IS_MAC
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    : IS_WIN
      ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).flatMap((r) => [join(r!, "Google/Chrome/Application/chrome.exe"), join(r!, "Microsoft/Edge/Application/msedge.exe")])
      : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"].map((n) => which(n) ?? "");
  const found = installed.find((p) => p && existsSync(p));
  if (found) return found;
  throw new Error("headless Chrome not found (run `npx playwright install chromium-headless-shell`, or set CHROME)");
}

function htmlToPdf(html: string, key: string): Buffer {
  const htmlFile = join(STATE_DIR, `notes-${key}.html`);
  const pdfFile = join(STATE_DIR, `notes-${key}.pdf`);
  writeFileSync(htmlFile, html);
  execFileSync(chromeBin(), ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdfFile}`, pathToFileURL(htmlFile).href], {
    stdio: "ignore",
    timeout: 90000,
    windowsHide: true,
  });
  return readFileSync(pdfFile);
}

/** Session of the meeting owner (no password needed: admin magic link), to call the wispr-ai edge function. */
async function ownerToken(db: ReturnType<typeof adminDb>, meetingId: number): Promise<string> {
  const { url, anonKey } = supabaseEnv();
  const { data: m } = await db.from("meetings").select("owner_sales_id").eq("id", meetingId).single();
  let q = db.from("sales").select("user_id").not("user_id", "is", null).eq("disabled", false);
  q = m?.owner_sales_id ? q.eq("id", m.owner_sales_id) : q.order("id").limit(1);
  const { data: sale } = await q.limit(1).maybeSingle();
  if (!sale?.user_id) throw new Error("no CRM user to act as");
  const { data: u, error: ue } = await db.auth.admin.getUserById(sale.user_id);
  if (ue || !u.user?.email) throw new Error(`user lookup failed: ${ue?.message}`);
  const { data: link, error: le } = await db.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  if (le || !link.properties?.hashed_token) throw new Error(`login link failed: ${le?.message}`);
  const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: s, error: se } = await anon.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (se || !s.session) throw new Error(`session failed: ${se?.message}`);
  return s.session.access_token;
}

async function ensureSummary(db: ReturnType<typeof adminDb>, meetingId: number, log: (m: string) => void) {
  const { data: m } = await db.from("meetings").select("client_summary").eq("id", meetingId).single();
  if (m?.client_summary) return m.client_summary as Json;
  log(`meeting ${meetingId}: writing client notes (Sonnet, a minute or two)`);
  const { url, anonKey } = supabaseEnv();
  const res = await fetch(`${url}/functions/v1/wispr-ai`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: anonKey, authorization: `Bearer ${await ownerToken(db, meetingId)}` },
    body: JSON.stringify({ action: "client_summary", meeting_id: meetingId }),
    signal: AbortSignal.timeout(600000),
  });
  const body: Json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`client_summary failed: ${body?.message ?? body?.error ?? res.status}`);
  return body.content as Json;
}

export async function buildNotes(meetingId: number, log: (m: string) => void = () => {}) {
  const db = adminDb();
  const summary = await ensureSummary(db, meetingId, log);
  const { data: m } = await db.from("meetings").select("id, title, started_at, summary_en").eq("id", meetingId).single();
  const { data: parts = [] } = await db.from("meeting_participants").select("display_name, role").eq("meeting_id", meetingId);
  const { data: tasks = [] } = await db.from("tasks").select("id, text, direction, status, due_date").eq("meeting_id", meetingId);
  const { data: decisions = [] } = await db.from("meeting_decisions").select("text").eq("meeting_id", meetingId);
  const self = (parts ?? []).find((p: Json) => p.role === "self");
  const clientNames = (parts ?? []).filter((p: Json) => p.role !== "mentioned" && p.role !== "self").map((p: Json) => p.display_name);
  const render = await loadRenderer();
  const out = render({
    title: m.title,
    startedAt: m.started_at,
    sender: self?.display_name ?? "Your name",
    clientNames,
    topics: (m.summary_en?.topics ?? []).map((t: Json) => t.title),
    summary: { tldr: summary.tldr ?? null, sections: summary.sections ?? [], done_so_far: summary.done_so_far ?? [], other_ideas: summary.other_ideas ?? [] },
    decisions: (decisions ?? []).map((d: Json) => d.text),
    tasks: tasks ?? [],
  });
  const pdf = htmlToPdf(out.pdfHtml, String(meetingId));
  return { title: m.title as string, clientNames, emailSheet: out.emailSheet, css: out.css, pdf, tasks: (tasks ?? []) as TaskLike[] };
}

/** Store the PDF in the private bucket and point the meeting at it. */
export async function storePdf(meetingId: number, pdf: Buffer): Promise<string> {
  const db = adminDb();
  const path = `meeting-${meetingId}/notes-${Date.now()}.pdf`;
  const { error } = await db.storage.from(BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: true });
  if (error) throw new Error(`pdf upload failed: ${error.message}`);
  const { error: ue } = await db.from("meetings").update({ client_notes_pdf: path, client_notes_pdf_at: new Date().toISOString() }).eq("id", meetingId);
  if (ue) throw new Error(`save pdf path failed: ${ue.message}`);
  return path;
}

export async function savePdfOnly(meetingId: number, log: (m: string) => void = () => {}) {
  const n = await buildNotes(meetingId, log);
  return { path: await storePdf(meetingId, n.pdf) };
}

// ---------- sending ----------

export type SendOptions = {
  meetingId: number;
  /** review: mail the user only. client: the approved notes to the client (button or reply). auto: straight to the client, the user in BCC. */
  mode: "review" | "client" | "auto";
  resend?: boolean;
  ignoreEligibility?: boolean;
  /** client address typed in the app or given in a reply: saved on the participant and contact */
  email?: string;
  dryRun?: boolean;
  log?: (m: string) => void;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export async function sendNotes(o: SendOptions) {
  const log = o.log ?? (() => {});
  const db = adminDb();
  const el = await eligibility(db, o.meetingId);
  if (!el.ok && !o.ignoreEligibility) return { sent: false, skipped: el.reason };
  let mode = o.mode;
  const settings = await notesSettings(db);
  if (mode !== "review" && !settings.clientSending) return { sent: false, skipped: "client sending is off" };
  const cls = mode === "review" ? ["review"] : ["client", "auto"];
  const { data: prior = [] } = await db.from("email_sends").select("id").eq("meeting_id", o.meetingId).eq("status", "sent").in("mode", cls).limit(1);
  if ((prior ?? []).length && !o.resend) return { sent: false, skipped: "already sent (use resend)" };

  // An address typed by the user wins and is remembered.
  if (o.email && el.clients.length && !o.dryRun) {
    const target = el.clients.find((c) => !c.email) ?? el.clients[0];
    await saveClientEmail(db, target, o.email.trim());
  }
  // Lookup order: participant, contact (done), then Wispr calendar attendees.
  if (el.clients.some((c) => !c.email)) {
    const found = await wisprEmails(db, o.meetingId, log);
    for (const c of el.clients) {
      const e = !c.email ? found.get(c.name.toLowerCase()) : null;
      if (e && !mine.has(e.toLowerCase()) && !o.dryRun) await saveClientEmail(db, c, e);
    }
  }
  const missing = el.clients.filter((c) => !c.email);
  const clientEmails = el.clients.filter((c) => c.email).map((c) => c.email!);
  // Auto mode never guesses: with no address it falls back to a review email.
  if (mode === "auto" && !clientEmails.length) mode = "review";

  const notes = await buildNotes(o.meetingId, log);
  const path = await storePdf(o.meetingId, notes.pdf);
  const clientLabel = (el.clientNames.length ? el.clientNames : notes.clientNames).join(" and ") || "client";
  const link = `${APP_URL}/#/meetings/${o.meetingId}/show`;
  const firstNames = (el.clients.filter((c) => c.email || mode === "review").map((c) => c.name.split(" ")[0]).join(" and ")) || "there";
  const bodyText = fillTemplate(settings.template, firstNames, notes.tasks);
  const bodyHtml = `<div style="font:14px/1.55 -apple-system,Helvetica,Arial,sans-serif;color:#1a1a1a">${esc(bodyText).replace(/\n/g, "<br>")}</div>`;
  let to: string[], cc: string[] = [], bcc: string[] = [], subject: string, html: string;
  if (mode === "review") {
    to = [REVIEW_TO];
    subject = `[Review] Notes for ${clientLabel}: ${notes.title}`;
    const dest = missing.length
      ? `No email on file for ${esc(missing.map((c) => c.name).join(", "))}.`
      : `It would go to ${esc(clientEmails.join(", "))}.`;
    html = `<div style="font:12px -apple-system,Helvetica,Arial,sans-serif;color:#666;margin:0 0 14px">Review copy, not sent to the client. ${dest} <a href="${link}">Open the meeting</a>.</div>${bodyHtml}`;
  } else {
    if (!clientEmails.length) return { sent: false, skipped: "no client email", needs_email: true };
    to = clientEmails;
    cc = TEAM_CC ? [TEAM_CC] : [];
    if (mode === "auto") bcc = [REVIEW_TO];
    subject = `Notes from our call: ${notes.title}`;
    html = bodyHtml;
  }
  // Hard guard for tests: NOTES_EMAIL_ONLY_TO limits every recipient.
  const only = process.env.NOTES_EMAIL_ONLY_TO?.toLowerCase();
  if (only && [...to, ...cc, ...bcc].some((a) => a.toLowerCase() !== only)) {
    throw new Error(`blocked: NOTES_EMAIL_ONLY_TO=${only} but recipients are ${[...to, ...cc, ...bcc].join(", ")}`);
  }
  if (o.dryRun) {
    writeFileSync(join(STATE_DIR, `dry-${o.meetingId}.html`), html);
    return { sent: false, dry_run: true, mode, to, cc, bcc, subject, pdf_path: path };
  }
  const row = { meeting_id: o.meetingId, to_emails: to, cc_emails: cc, mode, subject, from_email: WORK_EMAIL };
  try {
    const r = await sendGmail({ to, cc, bcc, subject, html, pdf: { name: `meeting-notes-${o.meetingId}.pdf`, data: notes.pdf } });
    await db.from("email_sends").insert({ ...row, status: "sent", message_id: r.message_id });
    log(`meeting ${o.meetingId}: ${mode} email sent to ${to.join(", ")}`);
    return { sent: true, mode, to, cc, bcc, subject, message_id: r.message_id, pdf_path: path };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("email_sends").insert({ ...row, status: "failed", error: msg.slice(0, 500) });
    throw e;
  }
}

// ---------- approval by reply ----------

const HANDLED = join(STATE_DIR, "handled-replies.json");
const ALLOWED_SENDERS = new Set([REVIEW_TO, WORK_EMAIL]);

/** Parse a reply's first words: "yes", "send" or "approved", optionally with a client address. */
export function parseApproval(text: string): { approved: boolean; email: string | null } {
  const t = text.replace(/^\s+/, "");
  const approved = /^(yes|send|approved?|ok,? send|go ahead)\b/i.test(t);
  const email = t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? null;
  return { approved, email: email && !mine.has(email.toLowerCase()) ? email : null };
}

/** Replies to [Review] emails in the work inbox. Only the review address or the sender Gmail may approve. */
export async function processReplies(log: (m: string) => void = () => {}, dryRun = false) {
  const db = adminDb();
  if (!(await notesSettings(db)).clientSending) return 0; // reply-to-approve is part of client sending
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data: reviews = [] } = await db.from("email_sends").select("meeting_id, message_id").eq("mode", "review").eq("status", "sent").not("message_id", "is", null).gte("sent_at", since);
  const open = new Map<string, number>(); // review thread id -> meeting
  for (const r of reviews ?? []) {
    const { data: done = [] } = await db.from("email_sends").select("id").eq("meeting_id", r.meeting_id).eq("status", "sent").in("mode", ["client", "auto"]).limit(1);
    if (!(done ?? []).length) open.set(r.message_id, r.meeting_id);
  }
  if (!open.size) return 0;
  const handled: string[] = existsSync(HANDLED) ? JSON.parse(readFileSync(HANDLED, "utf8")) : [];
  let sent = 0;
  for (const rep of await fetchReviewReplies()) {
    const meetingId = open.get(rep.threadId);
    if (!meetingId || handled.includes(rep.messageId) || rep.messageId === rep.threadId) continue;
    if (!ALLOWED_SENDERS.has(rep.sender)) continue;
    const { approved, email } = parseApproval(rep.preview);
    handled.push(rep.messageId);
    if (!dryRun) writeFileSync(HANDLED, JSON.stringify(handled.slice(-200)));
    if (!approved) continue;
    log(`meeting ${meetingId}: approval reply from ${rep.sender}${email ? ` with ${email}` : ""}`);
    if (dryRun) continue;
    const r = await sendNotes({ meetingId, mode: "client", email: email ?? undefined, log });
    log(`meeting ${meetingId}: ${JSON.stringify(r)}`);
    if (r.sent) {
      sent++;
      await db.from("sync_runs").insert({ source: "auto-email", finished_at: new Date().toISOString(), meetings_seen: 1, log: `meeting ${meetingId}: approved by reply, notes sent to ${r.to?.join(", ")}` });
    }
  }
  return sent;
}

/** Ready meetings from the last 3 days that still need a notes email, per the current settings. */
export async function pendingNotes(db = adminDb()) {
  const s = await notesSettings(db);
  if (!s.review && !(s.auto && s.clientSending)) return { settings: s, ids: [] as number[], mode: null };
  const mode = s.auto && s.clientSending ? "auto" : "review";
  // Only calls from after the agents were installed (install.ts writes notes_since); never backfills old meetings.
  let installed = 0;
  try {
    installed = Date.parse(JSON.parse(readFileSync(join(STATE_DIR, "state.json"), "utf8")).notes_since ?? "");
  } catch {
    /* no state yet */
  }
  if (!Number.isFinite(installed)) return { settings: s, ids: [] as number[], mode: null };
  const since = new Date(Math.max(Date.now() - 3 * 86400000, installed)).toISOString();
  const { data: ms = [] } = await db.from("meetings").select("id").eq("status", "ready").eq("is_private", false).gte("started_at", since).order("id");
  const ids: number[] = [];
  for (const m of ms ?? []) {
    const { data: sent = [] } = await db.from("email_sends").select("id").eq("meeting_id", m.id).in("mode", [mode, ...(mode === "auto" ? ["client"] : [])]).limit(1);
    if ((sent ?? []).length) continue;
    // a failed attempt retries on later ticks, but at most 3 times
    const { data: failed = [] } = await db.from("email_sends").select("id").eq("meeting_id", m.id).eq("status", "failed");
    if ((failed ?? []).length >= 3) continue;
    if ((await eligibility(db, m.id)).ok) ids.push(m.id);
  }
  return { settings: s, ids, mode: mode as "auto" | "review" };
}
