// Meeting CRM as a local MCP server (stdio), so Claude Code, Claude Desktop, Cursor or any other
// MCP app on this Mac can read the CRM and make a few safe changes.
//
//   node --experimental-strip-types --no-warnings scripts/mcp/server.ts
//
// Reads the local Supabase stack (keys from `npx supabase status`, see agent-helper/env.ts).
// Safety: private meetings (therapy etc.) are never returned. No tool deletes anything, sends an
// email or writes to Wispr. Writes are limited to promises, follow-ups and contact notes.
// `ask` goes through the app's own Ask (needs the agent helper running for open questions).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseEnv } from "../agent-helper/env.ts";
import { APP_URL } from "../agent-helper/env.ts";
import { adminDb } from "../agent-helper/pipelineNode.ts";
import { compactMeeting, personName, queryWords, todayIso } from "./format.ts";

type Row = Record<string, any>;
const db = adminDb();
const OWNER_SALES_ID = Number(process.env.CRM_SALES_ID || 1);

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });
const fail = (msg: string) => ({ content: [{ type: "text" as const, text: msg }], isError: true });
function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}
const link = (path: string) => `${APP_URL}/#${path}`;

/** Promises tied to a private meeting never leave the CRM. */
async function dropPrivate<T extends Row>(rows: T[]): Promise<T[]> {
  const ids = new Set(must(await db.from("meetings").select("id").eq("is_private", true), "private ids").map((r: Row) => r.id));
  return rows.filter((r) => !r.meeting_id || !ids.has(r.meeting_id));
}
const withoutFts = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "fts" && !k.endsWith("_fts")));

async function publicMeeting(id: number): Promise<Row | null> {
  const m = must(await db.from("meetings").select("*").eq("id", id).maybeSingle(), "meeting");
  return m && !m.is_private ? m : null;
}

const server = new McpServer(
  { name: "meeting-crm", version: "1.0.0" },
  {
    instructions:
      "The owner's Meeting CRM (calls recorded with Wispr Flow, analysed by Claude). Use it for questions about clients, calls, promises (i_owe = the owner owes, they_owe = the other side owes), follow-ups and deals. Start with `overview` for 'what is going on', `ask` for open questions about what was said, `find_people` / `get_person` for a person, `list_meetings` / `get_meeting` for calls. Dates are YYYY-MM-DD in Asia/Kolkata. Every result has an `app_link` to open it in the CRM.",
  },
);

// ---------- read ----------

server.registerTool(
  "overview",
  { description: "Today's picture: late promises both ways, follow-ups due in the next 7 days, upcoming and recent calls, open deals.", inputSchema: {} },
  async () => {
    const today = todayIso();
    const in7 = todayIso(7);
    const [late, followUps, upcoming, recent, deals] = await Promise.all([
      db.from("promise_ledger").select("id, text, direction, due_date, days_late, contact_name, meeting_id, meeting_title").eq("status", "open").lt("due_date", today).order("due_date"),
      db.from("contacts").select("id, first_name, last_name, next_follow_up, next_follow_up_note").is("archived_at", null).lte("next_follow_up", in7).not("next_follow_up", "is", null).order("next_follow_up"),
      db.from("meetings_summary").select("id, title, started_at, company_name").eq("is_private", false).gte("started_at", new Date().toISOString()).order("started_at").limit(5),
      db.from("meetings_summary").select("id, title, started_at, company_name, score, nb_promises").eq("is_private", false).eq("is_archived", false).lt("started_at", new Date().toISOString()).order("started_at", { ascending: false }).limit(5),
      db.from("deals").select("id, name, stage, amount, currency").is("archived_at", null).not("stage", "in", "(done,discarded,won,lost)").order("amount", { ascending: false, nullsFirst: false }),
    ]);
    return ok({
      today,
      late_promises: await dropPrivate(must(late, "promises")),
      follow_ups_due: must(followUps, "follow-ups").map((c: Row) => ({ id: c.id, name: personName(c), date: c.next_follow_up, reason: c.next_follow_up_note })),
      upcoming_calls: must(upcoming, "upcoming"),
      recent_calls: must(recent, "recent"),
      open_deals: must(deals, "deals"),
      app_link: link("/"),
    });
  },
);

server.registerTool(
  "ask",
  {
    description: "Ask anything about the owner's meetings in plain language (who said what, which clients worried about price, what did X promise). Answers come with source calls and quotes. Same engine as the Ask screen in the app.",
    inputSchema: { question: z.string().min(3), contact_id: z.number().int().optional(), company_id: z.number().int().optional() },
  },
  async ({ question, contact_id, company_id }) => {
    const { url, anonKey } = supabaseEnv();
    const auth = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data, error } = await auth.auth.signInWithPassword({
      email: process.env.CRM_EMAIL || "owner@meeting-crm.local",
      password: process.env.CRM_PASSWORD || "wisprcrm",
    });
    if (error || !data.session) return fail(`Could not sign in to the CRM: ${error?.message ?? "no session"}`);
    const res = await fetch(`${url}/functions/v1/wispr-ai`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${data.session.access_token}`, apikey: anonKey },
      body: JSON.stringify({ action: "ask", question, scope: { contact_id, company_id } }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return fail(`Ask failed (${res.status}): ${body.error ?? JSON.stringify(body)}. Is the agent helper running (npm run agent:helper)?`);
    return ok({ answer: body.answer_md, sources: body.sources, app_link: link("/ask") });
  },
);

server.registerTool(
  "search",
  { description: "Keyword search across people, companies, deals, open promises and notes.", inputSchema: { query: z.string().min(2), limit: z.number().int().min(1).max(50).default(20) } },
  async ({ query, limit }) => ok(must(await db.rpc("global_search", { query, max_results: limit }), "search")),
);

server.registerTool(
  "list_meetings",
  {
    description: "List calls, newest first. Private meetings are never included; archived ones only when asked.",
    inputSchema: {
      since: z.string().optional().describe("YYYY-MM-DD"),
      until: z.string().optional().describe("YYYY-MM-DD, exclusive"),
      query: z.string().optional().describe("Words to find in the title, company or participant names, any order (e.g. \"Lakshmi contract\")"),
      company_id: z.number().int().optional(),
      include_archived: z.boolean().default(false),
      limit: z.number().int().min(1).max(100).default(25),
    },
  },
  async ({ since, until, query, company_id, include_archived, limit }) => {
    let q = db
      .from("meetings_summary")
      .select("id, title, started_at, duration_min, meeting_type, company_name, participants, score, nb_promises, nb_late, status, is_archived")
      .eq("is_private", false)
      .order("started_at", { ascending: false })
      .limit(limit);
    if (!include_archived) q = q.eq("is_archived", false);
    if (since) q = q.gte("started_at", since);
    if (until) q = q.lt("started_at", until);
    // Every word must appear in the title, the company or a participant's name, in any order.
    for (const w of queryWords(query)) {
      const people = must(await db.from("meeting_participants").select("meeting_id").ilike("display_name", `%${w}%`), "participants");
      const ids = [...new Set(people.map((p: Row) => p.meeting_id))];
      q = q.or([`title.ilike.%${w}%`, `company_name.ilike.%${w}%`, ...(ids.length ? [`id.in.(${ids.join(",")})`] : [])].join(","));
    }
    if (company_id) q = q.eq("company_id", company_id);
    const rows = must(await q, "meetings");
    if (!rows.length && query) return fail(`No meeting matches "${query}". Try fewer words (a person or company name), list_meetings without a query, or ask("${query}").`);
    return ok(rows.map((m: Row) => ({ ...m, app_link: link(`/meetings/${m.id}/show`) })));
  },
);

server.registerTool(
  "get_meeting",
  {
    description: "One call in full: summary, topics, decisions, promises both ways, people, scorecard. Set include_transcript for the raw transcript (long).",
    inputSchema: { id: z.number().int(), include_transcript: z.boolean().default(false) },
  },
  async ({ id, include_transcript }) => {
    const m = await publicMeeting(id);
    if (!m) return fail(`Meeting ${id} not found (or it is private).`);
    const [people, decisions, promises, score] = await Promise.all([
      db.from("meeting_participants").select("display_name, contact_id, role, talk_pct").eq("meeting_id", id),
      db.from("meeting_decisions").select("text").eq("meeting_id", id),
      db.from("promise_ledger").select("id, text, direction, status, due_date, contact_name").eq("meeting_id", id),
      db.from("scorecards").select("overall, price_discussed, next_step_locked, next_step_date, hesitations, coaching").eq("meeting_id", id).maybeSingle(),
    ]);
    return ok({
      ...compactMeeting(m, include_transcript),
      people: must(people, "people"),
      decisions: must(decisions, "decisions").map((d: Row) => d.text),
      promises: must(promises, "promises"),
      scorecard: must(score, "scorecard"),
      app_link: link(`/meetings/${id}/show`),
    });
  },
);

server.registerTool(
  "list_promises",
  {
    description: "Promises from calls. direction i_owe = the owner owes, they_owe = the other side owes.",
    inputSchema: {
      direction: z.enum(["i_owe", "they_owe", "any"]).default("any"),
      status: z.enum(["open", "done", "snoozed", "any"]).default("open"),
      overdue_only: z.boolean().default(false),
      contact_id: z.number().int().optional(),
      limit: z.number().int().min(1).max(200).default(50),
    },
  },
  async ({ direction, status, overdue_only, contact_id, limit }) => {
    let q = db
      .from("promise_ledger")
      .select("id, text, direction, status, due_date, days_late, contact_id, contact_name, company_name, meeting_id, meeting_title, evidence_quote")
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(limit);
    if (direction !== "any") q = q.eq("direction", direction);
    if (status !== "any") q = q.eq("status", status);
    if (overdue_only) q = q.lt("due_date", todayIso());
    if (contact_id) q = q.eq("contact_id", contact_id);
    return ok(await dropPrivate(must(await q, "promises")));
  },
);

server.registerTool(
  "find_people",
  { description: "Find people by name, company or title. Returns ids for get_person.", inputSchema: { query: z.string().min(1), include_archived: z.boolean().default(false) } },
  async ({ query, include_archived }) => {
    const like = `%${query}%`;
    let q = db
      .from("contacts_summary")
      .select("id, first_name, last_name, title, company_name, status, last_seen, next_follow_up, archived_at")
      .or(`first_name.ilike.${like},last_name.ilike.${like},title.ilike.${like},company_name.ilike.${like}`)
      .order("last_seen", { ascending: false, nullsFirst: false })
      .limit(25);
    if (!include_archived) q = q.is("archived_at", null);
    return ok(must(await q, "people").map((c: Row) => ({ ...c, app_link: link(`/contacts/${c.id}/show`) })));
  },
);

server.registerTool(
  "get_person",
  { description: "Everything about one person: who they are, calls they were on, open promises both ways, next follow-up and why, recent notes.", inputSchema: { id: z.number().int() } },
  async ({ id }) => {
    const c = must(await db.from("contacts_summary").select("*").eq("id", id).maybeSingle(), "person");
    if (!c) return fail(`Person ${id} not found.`);
    const [calls, promises, notes] = await Promise.all([
      db.from("meeting_participants").select("meeting_id, meetings!inner(id, title, started_at, is_private)").eq("contact_id", id).eq("meetings.is_private", false),
      db.from("promise_ledger").select("id, text, direction, status, due_date, meeting_id, meeting_title").eq("contact_id", id).eq("status", "open"),
      db.from("contact_notes").select("text, date").eq("contact_id", id).order("date", { ascending: false }).limit(5),
    ]);
    return ok({
      ...withoutFts(c),
      name: personName(c),
      calls: must(calls, "calls").map((p: Row) => p.meetings).sort((a: Row, b: Row) => String(b.started_at).localeCompare(String(a.started_at))),
      open_promises: await dropPrivate(must(promises, "promises")),
      recent_notes: must(notes, "notes"),
      app_link: link(`/contacts/${id}/show`),
    });
  },
);

server.registerTool(
  "list_deals",
  { description: "Deals with stage and amount.", inputSchema: { stage: z.string().optional(), include_closed: z.boolean().default(false) } },
  async ({ stage, include_closed }) => {
    let q = db.from("deals").select("id, name, stage, amount, currency, price_floor, expected_closing_date, company_id, contact_ids, updated_at").is("archived_at", null).order("updated_at", { ascending: false });
    if (stage) q = q.eq("stage", stage);
    else if (!include_closed) q = q.not("stage", "in", "(done,discarded,won,lost)");
    return ok(must(await q, "deals").map((d: Row) => ({ ...d, app_link: link(`/deals/${d.id}/show`) })));
  },
);

// ---------- write (local CRM only: nothing is deleted, sent or written to Wispr) ----------

server.registerTool(
  "add_promise",
  {
    description: "Add a promise. direction i_owe = the owner will do it, they_owe = the other person will.",
    inputSchema: {
      text: z.string().min(3),
      direction: z.enum(["i_owe", "they_owe"]),
      contact_id: z.number().int().optional(),
      meeting_id: z.number().int().optional(),
      due_date: z.string().optional().describe("YYYY-MM-DD"),
    },
  },
  async ({ text, direction, contact_id, meeting_id, due_date }) => {
    const row = must(
      await db
        .from("tasks")
        .insert({
          text,
          direction,
          contact_id: contact_id ?? null,
          meeting_id: meeting_id ?? null,
          due_date: due_date ?? null,
          due_source: due_date ? "explicit" : "none",
          type: "follow-up",
          created_by: "user",
          sales_id: OWNER_SALES_ID,
          owner_sales_id: direction === "i_owe" ? OWNER_SALES_ID : null,
          owner_contact_id: direction === "they_owe" ? (contact_id ?? null) : null,
        })
        .select("id")
        .single(),
      "add promise",
    );
    return ok({ added: row.id, app_link: link("/promises") });
  },
);

server.registerTool(
  "update_promise",
  {
    description: "Mark a promise done, reopen it, snooze it, or change its due date.",
    inputSchema: { id: z.number().int(), status: z.enum(["open", "done", "snoozed"]).optional(), due_date: z.string().optional().describe("YYYY-MM-DD"), snoozed_until: z.string().optional() },
  },
  async ({ id, status, due_date, snoozed_until }) => {
    const patch: Row = { updated_at: new Date().toISOString(), edited: true };
    if (status) {
      patch.status = status;
      patch.done_date = status === "done" ? new Date().toISOString() : null;
    }
    if (due_date) Object.assign(patch, { due_date, due_source: "explicit" });
    if (snoozed_until) Object.assign(patch, { snoozed_until, status: "snoozed" });
    const row = must(await db.from("tasks").update(patch).eq("id", id).select("id, text, status, due_date").maybeSingle(), "update promise");
    return row ? ok({ updated: row }) : fail(`Promise ${id} not found.`);
  },
);

server.registerTool(
  "set_follow_up",
  {
    description: "Set (or clear) the next follow-up for a person, with a short reason and optionally the call it came from.",
    inputSchema: { contact_id: z.number().int(), date: z.string().nullable().describe("YYYY-MM-DD, or null to clear"), note: z.string().optional(), meeting_id: z.number().int().optional() },
  },
  async ({ contact_id, date, note, meeting_id }) => {
    const patch = date
      ? { next_follow_up: date, next_follow_up_note: note ?? null, next_follow_up_meeting_id: meeting_id ?? null }
      : { next_follow_up: null, next_follow_up_note: null, next_follow_up_meeting_id: null };
    const row = must(await db.from("contacts").update(patch).eq("id", contact_id).select("id, first_name, last_name, next_follow_up, next_follow_up_note").maybeSingle(), "follow-up");
    return row ? ok({ updated: row }) : fail(`Person ${contact_id} not found.`);
  },
);

server.registerTool(
  "add_note",
  { description: "Add a note to a person's timeline.", inputSchema: { contact_id: z.number().int(), text: z.string().min(1) } },
  async ({ contact_id, text }) => {
    const row = must(await db.from("contact_notes").insert({ contact_id, text, sales_id: OWNER_SALES_ID }).select("id").single(), "add note");
    return ok({ added: row.id, app_link: link(`/contacts/${contact_id}/show`) });
  },
);

await server.connect(new StdioServerTransport());
