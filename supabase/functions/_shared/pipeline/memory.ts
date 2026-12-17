// What the CRM has learned from the user's corrections (T12). Aliases resolve in code (no tokens);
// rules and notes become a short "Known facts about this user" block; people seen before bring
// a capped "Context from past calls" block. Old transcripts are never resent.
import { normalizeName } from "./matching.ts";
import type { Extraction } from "./types.ts";

export type MemoryKind = "speaker_alias" | "self_alias" | "contact_alias" | "company_alias" | "title_rule" | "type_rule" | "note";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export type MemoryRow = {
  id?: number;
  kind: MemoryKind;
  key: string;
  value: Row;
  source_meeting_id?: number | null;
  created_at?: string;
};

export type Aliases = {
  /** Normalised labels that always mean the user. */
  self: string[];
  /** Normalised transcript label to the contact it was linked to. */
  speakers: Record<string, { contact_id: number | null; name: string }>;
  /** Normalised extracted name to the contact or canonical name the user chose. */
  contacts: Record<string, { contact_id: number | null; name: string }>;
  /** Normalised extracted company name to the canonical company name. */
  companies: Record<string, string>;
};

/** One key format for every kind: lowercase, no accents or honorifics, single spaces. */
export const memKey = (s: string | null | undefined) => normalizeName(s);

export function buildAliases(rows: MemoryRow[]): Aliases {
  const a: Aliases = { self: [], speakers: {}, contacts: {}, companies: {} };
  for (const r of rows) {
    const k = memKey(r.key);
    if (!k) continue;
    if (r.kind === "self_alias") a.self.push(k);
    else if (r.kind === "speaker_alias" && r.value?.name) a.speakers[k] = { contact_id: r.value.contact_id ?? null, name: String(r.value.name) };
    else if (r.kind === "contact_alias" && r.value?.name) a.contacts[k] = { contact_id: r.value.contact_id ?? null, name: String(r.value.name) };
    else if (r.kind === "company_alias" && r.value?.name) a.companies[k] = String(r.value.name);
  }
  return a;
}

/** The meeting type the user set for a meeting with this title before, if any. */
export function typeRuleFor(rows: MemoryRow[], title: string | null | undefined): string | null {
  const k = memKey(title);
  if (!k) return null;
  const hit = rows.find((r) => r.kind === "type_rule" && memKey(r.key) === k);
  return hit?.value?.meeting_type ? String(hit.value.meeting_type) : null;
}

/** Rewrite names in the extraction to what the user taught. Returns how many names changed. */
export function applyAliasesToExtraction(ex: Extraction, a: Aliases): number {
  let n = 0;
  const person = (name: string) => {
    const hit = a.contacts[memKey(name)];
    if (hit && hit.name !== name) {
      n++;
      return hit.name;
    }
    return name;
  };
  const company = (name: string | null) => {
    if (!name) return name;
    const hit = a.companies[memKey(name)];
    if (hit && hit !== name) {
      n++;
      return hit;
    }
    return name;
  };
  for (const p of ex.people ?? []) {
    p.name = person(p.name);
    p.company = company(p.company);
  }
  for (const r of ex.relationships ?? []) {
    r.from = person(r.from);
    r.to = person(r.to);
  }
  for (const c of ex.companies ?? []) c.name = company(c.name) ?? c.name;
  for (const p of ex.promises ?? []) {
    p.owner.name = person(p.owner.name);
    p.counterparty = p.counterparty ? person(p.counterparty) : p.counterparty;
  }
  return n;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trim()}.` : s);
const MAX_FACT_CHARS = 3200; // about 800 tokens
const MAX_PAST_CHARS = 6000; // about 1,500 tokens

/** Short block of what the user taught, newest first, capped at about 800 tokens. Empty when nothing is known. */
export function knownFactsBlock(rows: MemoryRow[], maxChars = MAX_FACT_CHARS): string {
  const newest = [...rows].sort((x, y) => String(y.created_at ?? "").localeCompare(String(x.created_at ?? "")));
  const lines: string[] = [];
  for (const r of newest) {
    const v = r.value ?? {};
    let line = "";
    if (r.kind === "self_alias") line = `"${r.key}" is the user.`;
    else if (r.kind === "speaker_alias") line = `Speaker label "${r.key}" is ${v.name}.`;
    else if (r.kind === "contact_alias") line = `"${r.key}" means ${v.name}.`;
    else if (r.kind === "company_alias") line = `Company "${r.key}" means ${v.name}.`;
    else if (r.kind === "title_rule") line = `A meeting titled "${r.key}" should be called "${v.title}".`;
    else if (r.kind === "type_rule") line = `A meeting titled "${r.key}" is a ${v.meeting_type} meeting.`;
    else if (r.kind === "note") line = String(v.text ?? "");
    line = clip(line, 240);
    if (!line) continue;
    if ([...lines, line].map((l) => `- ${l}`).join("\n").length > maxChars) break;
    lines.push(line);
  }
  return lines.map((l) => `- ${l}`).join("\n");
}

export type PastContext = {
  meetings: { title: string; date: string; one_liner: string | null; user_notes: string | null; people: string[] }[];
  promises: { text: string; due: string | null; who: string }[];
  notes: { who: string; text: string }[];
};

/** The last meetings, open promises and notes for people seen before, capped at about 1,500 tokens. */
export function pastContextBlock(c: PastContext, maxChars = MAX_PAST_CHARS): string {
  const parts: string[] = [];
  const room = () => maxChars - parts.join("\n").length;
  const add = (line: string) => {
    if (line.length + 1 <= room()) parts.push(line);
  };
  if (c.meetings.length) {
    add("Last calls with these people:");
    for (const m of c.meetings) {
      add(`- ${m.date}, ${clip(m.title, 80)}${m.people.length ? ` (${m.people.join(", ")})` : ""}: ${clip(m.one_liner ?? "no summary", 280)}`);
      if (m.user_notes?.trim()) add(`  Your notes: ${clip(m.user_notes.trim().replace(/\s+/g, " "), 400)}`);
    }
  }
  if (c.promises.length) {
    add("Open promises with them:");
    for (const p of c.promises) add(`- ${p.who}: ${clip(p.text, 160)}${p.due ? ` (due ${p.due})` : ""}`);
  }
  if (c.notes.length) {
    add("Your notes on them:");
    for (const n of c.notes) add(`- ${n.who}: ${clip(n.text.replace(/\s+/g, " "), 240)}`);
  }
  return parts.join("\n");
}

/** Load all memory rows. A missing table (migration not applied) just means nothing is learned yet. */
export async function loadMemory(db: Row): Promise<MemoryRow[]> {
  try {
    const res = await db.from("crm_memory").select("kind, key, value, source_meeting_id, created_at").order("created_at", { ascending: false }).limit(500);
    return res?.error ? [] : ((res?.data ?? []) as MemoryRow[]);
  } catch {
    return [];
  }
}

/** Gather the last two earlier meetings with these contacts, their open promises and the user's notes. No transcripts. */
export async function loadPastContext(
  db: Row,
  meeting: { id: number; started_at: string | null },
  contactIds: number[],
  contactName: (id: number) => string,
): Promise<PastContext> {
  const out: PastContext = { meetings: [], promises: [], notes: [] };
  const ids = [...new Set(contactIds)];
  if (!ids.length) return out;
  try {
    const mp = (await db.from("meeting_participants").select("meeting_id, contact_id").in("contact_id", ids).neq("meeting_id", meeting.id)).data ?? [];
    const meetingIds = [...new Set(mp.map((r: Row) => r.meeting_id))];
    if (meetingIds.length) {
      let q = db.from("meetings").select("id, title, started_at, summary_en, user_notes").in("id", meetingIds).eq("is_private", false).order("started_at", { ascending: false }).limit(2);
      if (meeting.started_at) q = q.lt("started_at", meeting.started_at);
      for (const m of (await q).data ?? []) {
        out.meetings.push({
          title: m.title,
          date: String(m.started_at ?? "").slice(0, 10),
          one_liner: m.summary_en?.one_liner ?? null,
          user_notes: m.user_notes ?? null,
          people: mp.filter((r: Row) => r.meeting_id === m.id && r.contact_id != null).map((r: Row) => contactName(r.contact_id)),
        });
      }
    }
    const tasks = (await db.from("tasks").select("text, due_date, contact_id").in("contact_id", ids).in("status", ["open", "snoozed", "ready_for_review"]).order("due_date", { ascending: true }).limit(8)).data ?? [];
    for (const t of tasks) out.promises.push({ text: t.text, due: t.due_date ? String(t.due_date).slice(0, 10) : null, who: contactName(t.contact_id) });
    const notes = (await db.from("contact_notes").select("contact_id, text, date").in("contact_id", ids).order("date", { ascending: false }).limit(6)).data ?? [];
    for (const n of notes) if (n.text?.trim()) out.notes.push({ who: contactName(n.contact_id), text: n.text });
  } catch {
    // context is a nice to have: never fail a meeting over it
  }
  return out;
}
