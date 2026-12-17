// The People CRM fills itself (T20): every person on a call, and everyone only talked about, becomes a contact.
// Rules: match by email, LinkedIn, then name (and what the user taught in crm_memory); create when nobody matches;
// fill only EMPTY fields (a field with a value may have been typed by the user, so a different value becomes an
// `update_contact` proposal instead); people only mentioned are marked source 'mentioned' and switch to 'met' when
// they attend a call; private meetings never create or change a contact.
import type { Db } from "./types.ts";
import { type CompanyLike, type ContactLike, matchCompany, matchContact, normalizeName, splitName, textSimilarity } from "./matching.ts";
import { buildAliases, memKey, type MemoryRow } from "./memory.ts";
import { must } from "./util.ts";

export const RELATIONSHIPS = ["client", "prospect", "partner", "peer", "vendor", "mentor", "team", "other"] as const;

/** What a call told us about one person. Everything except the name is optional. */
export type PersonInfo = {
  name: string;
  /** Spoke or was invited. False means only talked about. */
  present: boolean;
  role?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedin?: string | null;
  city?: string | null;
  relationship?: string | null;
  about?: string | null;
};

type Row = Record<string, any>; // deno-lint-ignore no-explicit-any

export type PeopleResult = {
  created: number;
  updated: number;
  met: number;
  mentioned: number;
  linked: number;
  proposals: number;
  contact_ids: number[];
};

const EMPTY: PeopleResult = { created: 0, updated: 0, met: 0, mentioned: 0, linked: 0, proposals: 0, contact_ids: [] };

const GENERIC = /^(speaker\s*\d*|unknown|guest|participant\s*\d*|spk_?\d+|you|me|someone|somebody|team|client|customer)$/i;
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const nz = (s: string | null | undefined) => {
  const t = clean(s);
  return t && !/^(null|none|n\/a|unknown|not said)$/i.test(t) ? t : null;
};

/** A real person name: not "Speaker 2", not empty, at least two letters. */
export function isPersonName(name: string | null | undefined): boolean {
  const n = clean(name);
  return n.length >= 2 && !GENERIC.test(n) && /\p{L}{2}/u.test(n);
}

export const normalizeRelationship = (r: string | null | undefined): string | null => {
  const x = normalizeName(r);
  return (RELATIONSHIPS as readonly string[]).includes(x) ? x : null;
};

const normPhone = (p: string) => p.replace(/[^\d+]/g, "");
const emptyArr = (v: unknown) => !Array.isArray(v) || v.length === 0;

type Rec = ContactLike & {
  title: string | null;
  city: string | null;
  phone_jsonb: { number: string; type?: string }[] | null;
  relationship_type: string | null;
  ai_summary: string | null;
  source: string | null;
  mentioned_in: number[] | null;
  first_seen: string | null;
  last_seen: string | null;
  first_contact_date: string | null;
};

const COLS =
  "id, first_name, last_name, company_id, email_jsonb, phone_jsonb, linkedin_url, title, city, relationship_type, ai_summary, source, mentioned_in, first_seen, last_seen, first_contact_date";

/** The fields we would fill or propose for an existing contact. Pure, so it is unit tested. */
export function planContactUpdate(
  c: Pick<Rec, "title" | "company_id" | "linkedin_url" | "city" | "relationship_type" | "ai_summary" | "email_jsonb" | "phone_jsonb">,
  p: { title: string | null; company_id: number | null; linkedin: string | null; city: string | null; relationship: string | null; about: string | null; email: string | null; phone: string | null },
): { patch: Row; conflicts: { field: string; label: string; from: string | null; to: string }[] } {
  const patch: Row = {};
  const conflicts: { field: string; label: string; from: string | null; to: string }[] = [];
  const text = (field: string, label: string, cur: string | null | undefined, next: string | null) => {
    if (!next) return;
    if (!clean(cur)) patch[field] = next;
    else if (normalizeName(cur) !== normalizeName(next)) conflicts.push({ field, label, from: clean(cur), to: next });
  };
  // a long sentence is a description, not a job title: fill an empty title with it but never propose it over a real one
  text("title", "title", c.title, clean(c.title) && (p.title?.length ?? 0) > 50 ? null : p.title);
  text("linkedin_url", "LinkedIn", c.linkedin_url, p.linkedin);
  text("city", "city", c.city, p.city);
  // "other" is the default nobody chose, so it counts as empty
  if (p.relationship) {
    if (!c.relationship_type || c.relationship_type === "other") patch.relationship_type = p.relationship;
    else if (c.relationship_type !== p.relationship) conflicts.push({ field: "relationship_type", label: "relationship", from: c.relationship_type, to: p.relationship });
  }
  if (p.company_id != null) {
    if (c.company_id == null) patch.company_id = p.company_id;
    else if (c.company_id !== p.company_id) conflicts.push({ field: "company_id", label: "company", from: String(c.company_id), to: String(p.company_id) });
  }
  if (p.about && !clean(c.ai_summary)) {
    patch.ai_summary = p.about;
    patch.ai_summary_updated_at = new Date().toISOString();
  }
  if (p.email) {
    const have = (c.email_jsonb ?? []).map((e) => (e?.email ?? "").toLowerCase());
    if (emptyArr(c.email_jsonb)) patch.email_jsonb = [{ email: p.email, type: "Work" }];
    else if (!have.includes(p.email.toLowerCase())) conflicts.push({ field: "email_jsonb", label: "email", from: have[0] ?? null, to: p.email });
  }
  if (p.phone) {
    const have = (c.phone_jsonb ?? []).map((x) => normPhone(x?.number ?? ""));
    if (emptyArr(c.phone_jsonb)) patch.phone_jsonb = [{ number: p.phone, type: "Work" }];
    else if (!have.includes(normPhone(p.phone))) conflicts.push({ field: "phone_jsonb", label: "phone", from: c.phone_jsonb?.[0]?.number ?? null, to: p.phone });
  }
  return { patch, conflicts };
}

const dateLabel = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 10) : "");

export async function syncPeople(input: {
  db: Db;
  meeting: { id: number; title: string; started_at: string | null; is_private?: boolean; edited_fields?: string[] };
  self: { id: number; names: string[] };
  people: PersonInfo[];
  log?: (m: string) => void;
}): Promise<PeopleResult> {
  const { db, meeting, self } = input;
  const mid = meeting.id;
  if (meeting.is_private) return { ...EMPTY };
  const edited = new Set(meeting.edited_fields ?? []);
  const at = meeting.started_at ?? new Date().toISOString();

  const contacts: Rec[] = must(await db.from("contacts").select(COLS), "load contacts") ?? [];
  const companies: CompanyLike[] = must(await db.from("companies").select("id, name"), "load companies") ?? [];
  const participants: Row[] = must(await db.from("meeting_participants").select("id, display_name, contact_id, role, sales_id, email, spoke").eq("meeting_id", mid), "load participants") ?? [];
  const memory: MemoryRow[] = must(await db.from("crm_memory").select("kind, key, value"), "load memory") ?? [];
  const aliases = buildAliases(memory);

  const selfNorm = [...self.names.map(normalizeName), ...aliases.self].filter(Boolean);
  const isSelf = (n: string) => {
    const x = normalizeName(n);
    return !x || selfNorm.some((s) => x === s || x === s.split(" ")[0]);
  };

  // Candidates: what the call said, plus every participant row (the invite list).
  const cands = new Map<string, PersonInfo & { participant?: Row }>();
  const add = (p: PersonInfo, participant?: Row) => {
    if (!isPersonName(p.name) || isSelf(p.name)) return;
    const alias = aliases.contacts[memKey(p.name)];
    const key = normalizeName(alias?.name ?? p.name);
    const cur = cands.get(key);
    if (!cur) {
      cands.set(key, { ...p, name: clean(alias?.name ?? p.name), participant });
      return;
    }
    cur.present = cur.present || p.present;
    cur.participant = cur.participant ?? participant;
    for (const f of ["role", "company", "email", "phone", "linkedin", "city", "relationship", "about"] as const) cur[f] = cur[f] ?? p[f] ?? null;
    if (p.name.length > cur.name.length && normalizeName(p.name).startsWith(normalizeName(cur.name))) cur.name = clean(p.name);
  };
  for (const p of participants) {
    if (p.role === "self" || p.sales_id != null) continue;
    add({ name: p.display_name, present: p.role !== "mentioned", email: p.email }, p);
  }
  for (const p of input.people) {
    // fold a first-name-only mention into a fuller name already on the list
    add(p);
  }

  const result: PeopleResult = { ...EMPTY, contact_ids: [] };
  const proposals: { kind: string; payload: Row; summary: string }[] = [];
  const companyById = new Map(companies.map((c) => [c.id, c.name]));

  for (const p of cands.values()) {
    const companyId = p.company ? (matchCompany(p.company, companies)?.id ?? null) : null;
    const alias = aliases.contacts[memKey(p.name)];
    let existing: Rec | null =
      (p.participant?.contact_id ? contacts.find((c) => c.id === p.participant!.contact_id) : null) ??
      (alias?.contact_id ? contacts.find((c) => c.id === alias.contact_id) : null) ??
      matchContact({ name: p.name, email: p.email, linkedin: p.linkedin }, contacts, companyId)?.contact as Rec ??
      null;
    // a first name alone must not claim a contact that clearly has a different last name
    const relationship = normalizeRelationship(p.relationship);
    const title = nz(p.role) ?? null;
    const unmatchedCompany = p.company && companyId == null ? nz(p.company) : null;
    const email = nz(p.email)?.includes("@") ? nz(p.email) : null;

    if (!existing) {
      const { first_name, last_name } = splitName(p.name);
      const row = {
        first_name,
        last_name,
        title: title ? (unmatchedCompany && !title.toLowerCase().includes(unmatchedCompany.toLowerCase()) ? `${title}, ${unmatchedCompany}` : title) : unmatchedCompany,
        company_id: companyId,
        email_jsonb: email ? [{ email, type: "Work" }] : [],
        phone_jsonb: nz(p.phone) ? [{ number: nz(p.phone), type: "Work" }] : [],
        linkedin_url: nz(p.linkedin),
        city: nz(p.city),
        relationship_type: relationship,
        ai_summary: nz(p.about),
        ai_summary_updated_at: nz(p.about) ? new Date().toISOString() : null,
        status: "cold",
        source: p.present ? "met" : "mentioned",
        mentioned_in: p.present ? [] : [mid],
        first_seen: at,
        last_seen: at,
        first_contact_date: p.present ? dateLabel(at) : null,
        tags: [],
        has_newsletter: false,
        sales_id: self.id,
      };
      const made = must(await db.from("contacts").insert(row).select(COLS).single(), "create contact");
      contacts.push(made as Rec);
      existing = made as Rec;
      result.created++;
    } else {
      const { patch, conflicts } = planContactUpdate(existing, {
        title,
        company_id: companyId,
        linkedin: nz(p.linkedin),
        city: nz(p.city),
        relationship,
        about: nz(p.about),
        email,
        phone: nz(p.phone),
      });
      if (existing.source === "mentioned" && p.present) {
        patch.source = "met";
        if (!existing.first_contact_date) patch.first_contact_date = dateLabel(at);
      }
      const seen = new Set(existing.mentioned_in ?? []);
      if (!p.present && !seen.has(mid)) patch.mentioned_in = [...seen, mid];
      if (p.present && seen.has(mid)) patch.mentioned_in = [...seen].filter((x) => x !== mid);
      if (!existing.last_seen || existing.last_seen < at) patch.last_seen = at;
      if (!existing.first_seen || existing.first_seen > at) patch.first_seen = at;
      if (Object.keys(patch).length) {
        must(await db.from("contacts").update(patch).eq("id", existing.id), "update contact");
        Object.assign(existing, patch);
        if (Object.keys(patch).some((k) => !["last_seen", "first_seen", "mentioned_in"].includes(k))) result.updated++;
      }
      const who = `${existing.first_name ?? ""} ${existing.last_name ?? ""}`.trim();
      for (const c of conflicts) {
        const show = c.field === "company_id" ? companyById.get(Number(c.to)) ?? c.to : c.to;
        proposals.push({
          kind: "update_contact",
          payload: { contact_id: existing.id, contact_name: who, field: c.field, value: c.field === "company_id" ? Number(c.to) : c.field === "email_jsonb" ? [{ email: c.to, type: "Work" }] : c.field === "phone_jsonb" ? [{ number: c.to, type: "Work" }] : c.to, from: c.from },
          summary: `Set ${who}'s ${c.label} to ${show}`,
        });
      }
    }

    result.contact_ids.push(existing.id);
    if (p.present) result.met++;
    else result.mentioned++;

    // participant row: link the existing row (always safe, the list itself is unchanged), or add the invited/spoken
    // person (never when the user edited the people list)
    if (p.present) {
      const row = p.participant ?? participants.find((x) => !x.contact_id && x.role !== "self" && x.sales_id == null && textSimilarity(x.display_name, p.name) >= 0.9);
      if (row && !row.contact_id) {
        must(await db.from("meeting_participants").update({ contact_id: existing.id }).eq("id", row.id), "link participant");
        row.contact_id = existing.id;
        result.linked++;
      } else if (!row && !edited.has("participants") && !participants.some((x) => x.contact_id === existing!.id)) {
        const made = must(
          await db.from("meeting_participants").insert({ meeting_id: mid, contact_id: existing.id, display_name: p.name, role: "attendee", spoke: false }).select("id, display_name, contact_id, role, sales_id, email, spoke").single(),
          "add participant",
        );
        participants.push(made);
        result.linked++;
      }
    }

    // a note on the contact that links the call (once per meeting)
    const link = `/meetings/${mid}/show`;
    const notes: { text: string | null }[] = must(await db.from("contact_notes").select("text").eq("contact_id", existing.id), "load notes") ?? [];
    if (!notes.some((n) => (n.text ?? "").includes(link))) {
      must(
        await db.from("contact_notes").insert({
          contact_id: existing.id,
          text: `${p.present ? "Met on call" : "Mentioned on call"}: [${meeting.title}](#${link}), ${dateLabel(at)}.`,
          date: at,
          sales_id: self.id,
        }),
        "add contact note",
      );
    }
  }

  // proposals for fields that already hold a value: replace this meeting's pending ones, skip what was decided before
  must(await db.from("crm_change_proposals").delete().eq("meeting_id", mid).eq("status", "pending").eq("kind", "update_contact"), "clear update proposals");
  if (proposals.length) {
    const decided: { summary: string | null }[] =
      must(await db.from("crm_change_proposals").select("summary").eq("kind", "update_contact").neq("status", "pending"), "load decided") ?? [];
    const fresh = proposals.filter((p) => !decided.some((d) => d.summary === p.summary));
    if (fresh.length) {
      must(await db.from("crm_change_proposals").insert(fresh.map((p) => ({ meeting_id: mid, kind: p.kind, payload: p.payload, summary: p.summary, status: "pending" }))), "insert update proposals");
    }
    result.proposals = fresh.length;
  }
  result.contact_ids = [...new Set(result.contact_ids)];
  input.log?.(`[${mid}] people: ${result.created} created, ${result.updated} updated, ${result.met} met, ${result.mentioned} mentioned, ${result.proposals} proposals`);
  return result;
}
