// Ask router (T08): questions the tables can answer (how many times met, late promises, price floors) are
// answered with plain queries and a fixed template, no model. Anything else returns null and goes to
// retrieval over the transcript chunks plus one Sonnet call.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { must } from "../_shared/pipeline/util.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export type RouterInput = {
  db: SupabaseClient; // acts as the user (row level security)
  question: string;
  scope: Row;
  /** Today as YYYY-MM-DD in the user's timezone. */
  today: string;
  tz: string;
  contacts: Row[];
};

export type Routed = { route: string; answer: string };

const localDay = (iso: string | null, tz: string) =>
  iso ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)) : "";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const niceDay = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** "this month", "last week", "in the last 10 days", "this year", "today". Null when no range is named. */
export function parseRange(q: string, today: string): { from: string; to: string; label: string } | null {
  const t = q.toLowerCase();
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (/\btoday\b/.test(t)) return { from: today, to: today, label: "today" };
  if (/\bthis month\b/.test(t)) return { from: `${y}-${pad(m)}-01`, to: today, label: "this month" };
  if (/\blast month\b/.test(t)) {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    const end = addDays(`${y}-${pad(m)}-01`, -1);
    return { from: `${py}-${pad(pm)}-01`, to: end, label: "last month" };
  }
  if (/\bthis year\b/.test(t)) return { from: `${y}-01-01`, to: today, label: "this year" };
  if (/\bthis week\b/.test(t)) {
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    return { from: addDays(today, -dow), to: today, label: "this week" };
  }
  if (/\blast week\b/.test(t)) {
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const start = addDays(today, -dow - 7);
    return { from: start, to: addDays(start, 6), label: "last week" };
  }
  const n = t.match(/\b(?:last|past) (\d{1,3}) days\b/);
  if (n) return { from: addDays(today, -Number(n[1])), to: today, label: `in the last ${n[1]} days` };
  return null;
}

const fullName = (c: Row) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();

/** One contact named in the question: full name first, else a first name nobody else shares. */
export function findContact(q: string, contacts: Row[], scope: Row): Row | null {
  const t = q.toLowerCase();
  const full = contacts.filter((c) => c.last_name && t.includes(fullName(c).toLowerCase()));
  if (full.length === 1) return full[0];
  if (full.length > 1) return null;
  const firsts = contacts.filter((c) => c.first_name && c.first_name.length >= 3 && new RegExp(`\\b${c.first_name.toLowerCase().replace(/[^a-z0-9]/g, "")}\\b`).test(t));
  if (firsts.length === 1) return firsts[0];
  if (firsts.length === 0 && scope.contact_id) return contacts.find((c) => c.id === Number(scope.contact_id)) ?? null;
  return null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function meetingsWith(db: SupabaseClient, contactId: number): Promise<Row[]> {
  const parts: Row[] = must(await db.from("meeting_participants").select("meeting_id").eq("contact_id", contactId), "participants") ?? [];
  const ids = [...new Set(parts.map((p) => p.meeting_id))];
  if (!ids.length) return [];
  return must(
    await db.from("meetings").select("id, title, started_at, duration_min").in("id", ids).eq("is_private", false).order("started_at", { ascending: false }),
    "meetings",
  ) ?? [];
}

// ---- intents

async function howManyTimes(i: RouterInput): Promise<Routed | null> {
  if (!/\bhow many (times|calls|meetings|sessions)\b/i.test(i.question)) return null;
  if (!/\b(met|meet|spoke|spoken|talk(ed)?|call(ed)?|meeting|sessions?)\b/i.test(i.question)) return null;
  const c = findContact(i.question, i.contacts, i.scope);
  if (!c) return null;
  const range = parseRange(i.question, i.today);
  const all = await meetingsWith(i.db, c.id);
  const inRange = range ? all.filter((m) => { const d = localDay(m.started_at, i.tz); return d >= range.from && d <= range.to; }) : all;
  const name = fullName(c);
  const when = range ? ` ${range.label} (${niceDay(range.from)} to ${niceDay(range.to)})` : " in total";
  if (!inRange.length) return { route: "count_meetings", answer: `You have not met ${name}${when}. No recorded calls match.` };
  const lines = inRange.map((m) => `- ${niceDay(localDay(m.started_at, i.tz))}: ${m.title}${m.duration_min ? `, ${m.duration_min} min` : ""} [m:${m.id}@0]`);
  return {
    route: "count_meetings",
    answer: `You met ${name} ${plural(inRange.length, "time")}${when}.\n\n${lines.join("\n")}`,
  };
}

async function latePromises(i: RouterInput): Promise<Routed | null> {
  const t = i.question.toLowerCase();
  if (!/\b(promise[sd]?|owe[sd]?|commitments?)\b/.test(t)) return null;
  if (!/\b(overdue|late|not done|haven'?t|have not|hasn'?t|not yet|pending|outstanding|still|open|undone)\b/.test(t)) return null;
  const mine = /\b(i|my)\b/.test(t) && !/\b(promise[sd]?|owe[sd]?) me\b/.test(t);
  const theirs = /\b(promise[sd]?|owe[sd]?) me\b/.test(t);
  if (mine === theirs) return null; // unclear whose promises: leave it to the model
  const direction = mine ? "i_owe" : "they_owe";
  const c = findContact(i.question, i.contacts, i.scope);
  let q = i.db
    .from("tasks")
    .select("id, text, due_date, status, direction, meeting_id, contact_id, evidence_ts_sec")
    .eq("direction", direction)
    .in("status", ["open", "ready_for_review"])
    .order("due_date", { ascending: true })
    .limit(60);
  if (c) q = q.or(`contact_id.eq.${c.id},owner_contact_id.eq.${c.id}`);
  const tasks: Row[] = must(await q, "tasks") ?? [];
  const late = tasks.filter((x) => x.due_date && localDay(x.due_date, i.tz) < i.today);
  const shown = /\b(overdue|late)\b/.test(t) ? late : tasks;
  if (!shown.length) return null; // nothing in the tables: the transcript may still hold it
  const who = c ? ` ${direction === "i_owe" ? "to" : "from"} ${fullName(c)}` : "";
  const line = (x: Row) => {
    const due = x.due_date ? localDay(x.due_date, i.tz) : null;
    const days = due && due < i.today ? Math.round((Date.parse(i.today) - Date.parse(due)) / 86400000) : 0;
    return `- ${x.text}${due ? ` Due ${niceDay(due)}${days ? `, ${plural(days, "day")} late` : ""}.` : " No due date."}${x.meeting_id ? ` [m:${x.meeting_id}@${x.evidence_ts_sec ?? 0}]` : ""}`;
  };
  const head =
    direction === "i_owe"
      ? `You have ${plural(tasks.length, "open promise")}${who}. ${late.length} ${late.length === 1 ? "is" : "are"} past due.`
      : `${plural(tasks.length, "open promise")}${who} ${tasks.length === 1 ? "is" : "are"} still owed to you. ${late.length} ${late.length === 1 ? "is" : "are"} past due.`;
  return { route: "late_promises", answer: `${head}\n\n${shown.map(line).join("\n")}` };
}

async function priceQuestion(i: RouterInput): Promise<Routed | null> {
  const t = i.question.toLowerCase();
  if (!/\b(price floor|floor price|floor|lowest (price|rate)|minimum (price|rate)|budget|asking price|ask price|quoted|offer(ed)?)\b/.test(t)) return null;
  const c = findContact(i.question, i.contacts, i.scope);
  if (!c) return null;
  const meetings = await meetingsWith(i.db, c.id);
  if (!meetings.length) return null;
  const kind = /\bfloor|lowest|minimum\b/.test(t) ? "floor" : /\bbudget\b/.test(t) ? "budget" : /\boffer/.test(t) ? "offer" : /\bask|quoted\b/.test(t) ? "ask" : null;
  let q = i.db
    .from("price_mentions")
    .select("text, amount, currency, kind, meeting_id, evidence_ts_sec")
    .in("meeting_id", meetings.map((m) => m.id))
    .limit(40);
  if (kind) q = q.eq("kind", kind);
  const rows: Row[] = must(await q, "prices") ?? [];
  if (!rows.length) return null;
  const date = (id: number) => niceDay(localDay(meetings.find((m) => m.id === id)?.started_at ?? null, i.tz));
  const lines = rows.map((r) => `- ${date(r.meeting_id)}, ${r.kind ?? "other"}: ${r.text} [m:${r.meeting_id}@${r.evidence_ts_sec ?? 0}]`);
  return {
    route: "price_mentions",
    answer: `${kind ? `${plural(rows.length, kind)} mentioned` : `${plural(rows.length, "price mention")}`} with ${fullName(c)}:\n\n${lines.join("\n")}`,
  };
}

export async function routeAsk(i: RouterInput): Promise<Routed | null> {
  for (const intent of [howManyTimes, latePromises, priceQuestion]) {
    const r = await intent(i);
    if (r) return r;
  }
  return null;
}
