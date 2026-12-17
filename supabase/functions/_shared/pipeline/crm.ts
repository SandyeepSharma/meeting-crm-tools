// Upsert the extraction into the CRM (PRD 10.3 step 5).
// Rules: rows a person edited are never touched; AI rows that were not edited are replaced on re-run;
// people and companies we cannot match become crm_change_proposals for the user to accept.
import type { Db, Extraction } from "./types.ts";
import {
  type CompanyLike,
  type ContactLike,
  matchCompany,
  matchContact,
  normalizeName,
  splitName,
  textSimilarity,
} from "./matching.ts";
import { type PeopleResult, syncPeople } from "./people.ts";
import type { SpeakerResolution } from "./speakers.ts";
import { clamp, isoDate, must } from "./util.ts";

export type CrmInput = {
  db: Db;
  meeting: {
    id: number;
    title: string;
    started_at: string | null;
    company_id: number | null;
    deal_id: number | null;
    /** Fields a person edited (T10). Never overwritten. */
    edited_fields?: string[];
  };
  self: { id: number; names: string[] };
  team: { id: number; first_name: string | null; last_name: string | null }[];
  extraction: Extraction;
  speakers: Map<string, SpeakerResolution>;
  dealStages: string[];
};

export type CrmResult = {
  company_id: number | null;
  deal_id: number | null;
  main_contact_id: number | null;
  contact_ids: number[];
  tasks_created: number;
  proposals: number;
  upsell: number;
  people?: PeopleResult;
};

type Proposal = { kind: string; payload: Record<string, unknown>; summary: string };

const COMPANY_NOISE = /\b(pvt|private|ltd|limited|llp|inc|co|company|group)\b/g;
const bare = (n: string) => normalizeName(n).replace(COMPANY_NOISE, "").trim();

/**
 * Which company a meeting may be linked to (T11). Only when a present participant belongs to it, or the company is
 * clearly the subject of the call (named in the title or the deal name). Anything else is only a candidate, which
 * becomes a proposal for the user to accept.
 */
export function linkCompany(input: {
  participantCompanyIds: (number | null | undefined)[];
  extractedCompanyIds: number[];
  companies: CompanyLike[];
  title: string;
  dealName?: string | null;
}): { company_id: number | null; via: "participant" | "subject" | null; candidate_id: number | null } {
  const fromPeople = input.participantCompanyIds.find((x) => x != null);
  if (fromPeople != null) return { company_id: fromPeople, via: "participant", candidate_id: null };
  const text = ` ${normalizeName(`${input.title} ${input.dealName ?? ""}`)} `;
  const subject = input.extractedCompanyIds.find((id) => {
    const name = bare(input.companies.find((c) => c.id === id)?.name ?? "");
    return name.length >= 3 && text.includes(` ${name} `);
  });
  if (subject != null) return { company_id: subject, via: "subject", candidate_id: null };
  return { company_id: null, via: null, candidate_id: input.extractedCompanyIds[0] ?? null };
}

/** A deal is only used when it belongs to the company the meeting is linked to. */
export function chooseDeal(
  currentDealId: number | null,
  companyId: number | null,
  deals: { id: number; company_id: number | null; archived_at: string | null }[],
): number | null {
  if (companyId == null) return null;
  const mine = deals.filter((d) => d.company_id === companyId);
  if (currentDealId != null) return mine.some((d) => d.id === currentDealId) ? currentDealId : null;
  return mine.find((d) => !d.archived_at)?.id ?? null;
}

const GENERIC_TITLE = /^(untitled|new meeting|meeting|call|quick call|video call|zoom meeting|google meet|wispr meeting|(meeting|call) (on|at|with)\b.*|[\d\s:./,-]+(am|pm)?|(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s.*\d.*)$/i;

/** True when a Wispr title says nothing about the call ("Meeting", "Untitled", a bare date). */
export const isGenericTitle = (title: string | null | undefined) => {
  const t = (title ?? "").trim();
  return !t || GENERIC_TITLE.test(t);
};

export async function upsertCrm(input: CrmInput): Promise<CrmResult> {
  const { db, meeting, self, extraction: ex } = input;
  const mid = meeting.id;

  // T20: everyone on or mentioned in the call becomes a contact first, so the matching below finds them
  const people = await syncPeople({
    db,
    meeting: { id: mid, title: meeting.title, started_at: meeting.started_at, edited_fields: meeting.edited_fields },
    self,
    people: ex.people.map((p) => ({
      name: p.name,
      present: p.present,
      role: p.role,
      company: p.company,
      email: p.email,
      phone: p.phone,
      linkedin: p.linkedin,
      city: p.city,
      relationship: p.relationship,
      about: p.about,
    })),
  });

  const contacts: (ContactLike & { status: string | null; last_seen: string | null })[] = must(
    await db.from("contacts").select("id, first_name, last_name, company_id, email_jsonb, linkedin_url, status, last_seen"),
    "load contacts",
  ) ?? [];
  const companies: CompanyLike[] = must(await db.from("companies").select("id, name"), "load companies") ?? [];
  const participants: { id: number; display_name: string; contact_id: number | null; role: string | null; sales_id: number | null }[] =
    must(await db.from("meeting_participants").select("id, display_name, contact_id, role, sales_id").eq("meeting_id", mid), "load participants") ?? [];

  const isSelfName = (n: string) => {
    const x = normalizeName(n);
    if (!x || x === "you") return true;
    return self.names.some((s) => {
      const y = normalizeName(s);
      return y && (x === y || x === y.split(" ")[0]);
    });
  };

  const proposals: Proposal[] = [];
  const byName = new Map<string, number>(); // normalized name -> contact id

  // Contacts already linked through participants and speaker resolution
  for (const p of participants) if (p.contact_id) byName.set(normalizeName(p.display_name), p.contact_id);
  for (const r of input.speakers.values()) if (r.contact_id) byName.set(normalizeName(r.name), r.contact_id);

  // 1. Company
  let companyId = meeting.company_id;
  const companyFor = new Map<string, number>();
  for (const c of ex.companies) {
    const m = matchCompany(c.name, companies);
    if (m) companyFor.set(normalizeName(c.name), m.id);
  }

  // 2. People
  const contactFor = (name: string | null | undefined): number | null => {
    if (!name) return null;
    const key = normalizeName(name);
    if (byName.has(key)) return byName.get(key)!;
    // first name only: a full name with another last name is a different person (Zubin Tiwari is not Zubin Rastogi),
    // and a bare first name that fits two people is ambiguous
    const keyFirst = key.split(" ")[0];
    if (keyFirst.length < 3 || key.split(" ").length > 1) return null;
    const hits = [...byName].filter(([k]) => k.split(" ")[0] === keyFirst);
    return new Set(hits.map(([, id]) => id)).size === 1 ? hits[0][1] : null;
  };

  const presentContactIds: number[] = [];
  for (const person of ex.people) {
    if (isSelfName(person.name)) continue;
    const personCompanyId = person.company ? (companyFor.get(normalizeName(person.company)) ?? matchCompany(person.company, companies)?.id ?? null) : null;
    let contactId = contactFor(person.name);
    if (!contactId) {
      const m = matchContact({ name: person.name, email: person.email }, contacts, personCompanyId ?? companyId);
      if (m) contactId = m.contact.id;
    }
    if (contactId) {
      byName.set(normalizeName(person.name), contactId);
      if (person.present) presentContactIds.push(contactId);
      continue;
    }
    const { first_name, last_name } = splitName(person.name);
    proposals.push({
      kind: "create_contact",
      payload: {
        first_name,
        last_name,
        title: person.role,
        company_name: person.company,
        company_id: personCompanyId,
        email: person.email,
        city: person.city,
        present: person.present,
      },
      summary: `Create contact ${person.name}${person.company ? ` (${person.company})` : ""}${person.present ? "" : ", mentioned"}`,
    });
  }
  for (const r of input.speakers.values()) if (r.contact_id && !r.is_self) presentContactIds.push(r.contact_id);
  const uniquePresent = [...new Set(presentContactIds)];
  const mainContactId = uniquePresent[0] ?? null;

  const edited = new Set(meeting.edited_fields ?? []);
  if (!companyId && !edited.has("company_id")) {
    const link = linkCompany({
      participantCompanyIds: uniquePresent.map((id) => contacts.find((c) => c.id === id)?.company_id),
      extractedCompanyIds: [...new Set(companyFor.values())],
      companies,
      title: meeting.title,
      dealName: ex.deal?.name,
    });
    companyId = link.company_id;
    if (link.candidate_id != null) {
      const cand = companies.find((c) => c.id === link.candidate_id);
      proposals.push({
        kind: "link_meeting",
        payload: { meeting_id: mid, company_id: link.candidate_id, company_name: cand?.name ?? null },
        summary: `Link this meeting to ${cand?.name ?? "company"}`,
      });
    }
  }
  for (const c of ex.companies) {
    if (companyFor.has(normalizeName(c.name))) continue;
    proposals.push({
      kind: "create_company",
      payload: { name: c.name, sector: c.sector, size: c.size_hint, description: c.description },
      summary: `Create company ${c.name}`,
    });
  }

  // Link present people to participant rows
  for (const contactId of uniquePresent) {
    if (edited.has("participants")) break; // the user edited the people list: never change it
    if (participants.some((p) => p.contact_id === contactId)) continue;
    const c = contacts.find((x) => x.id === contactId);
    if (!c) continue;
    const full = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();
    const row = participants.find((p) => !p.contact_id && p.role !== "self" && textSimilarity(p.display_name, full) >= 0.9);
    if (row) {
      must(await db.from("meeting_participants").update({ contact_id: contactId }).eq("id", row.id), "link participant");
      row.contact_id = contactId;
    } else {
      must(
        await db.from("meeting_participants").insert({ meeting_id: mid, contact_id: contactId, display_name: full, role: "attendee", spoke: false }),
        "add participant",
      );
    }
  }
  // last_seen
  if (meeting.started_at) {
    for (const id of uniquePresent) {
      const c = contacts.find((x) => x.id === id);
      if (c && (!c.last_seen || c.last_seen < meeting.started_at)) {
        await db.from("contacts").update({ last_seen: meeting.started_at }).eq("id", id);
      }
    }
  }

  // 3. Deal
  let dealId = meeting.deal_id;
  const deals: { id: number; name: string; stage: string; company_id: number | null; archived_at: string | null }[] = companyId
    ? must(await db.from("deals").select("id, name, stage, company_id, archived_at").eq("company_id", companyId).order("id", { ascending: false }), "load deals") ?? []
    : [];
  // never link a deal that belongs to another company (a deal the user picked is kept as is)
  if (!edited.has("deal_id")) dealId = chooseDeal(dealId, companyId, deals);
  if (ex.deal) {
    const current = deals.find((d) => d.id === dealId);
    const order = input.dealStages;
    if (current) {
      const from = order.indexOf(current.stage);
      const to = order.indexOf(ex.deal.stage);
      if (to > from && from >= 0) {
        proposals.push({
          kind: "move_deal_stage",
          payload: { deal_id: current.id, from: current.stage, to: ex.deal.stage },
          summary: `Move deal "${current.name}" to ${ex.deal.stage.replace(/-/g, " ")}`,
        });
      }
    } else {
      proposals.push({
        kind: "create_deal",
        payload: {
          name: ex.deal.name,
          company_id: companyId,
          stage: ex.deal.stage,
          amount: ex.deal.amount,
          currency: ex.deal.currency ?? "INR",
          contact_ids: uniquePresent,
        },
        summary: `Create deal ${ex.deal.name}`,
      });
    }
  }

  // 4. Price mentions (no edited flag: replace)
  must(await db.from("price_mentions").delete().eq("meeting_id", mid), "clear price mentions");
  if (ex.price_mentions.length) {
    must(
      await db.from("price_mentions").insert(
        ex.price_mentions.map((p) => ({
          meeting_id: mid,
          company_id: companyId,
          contact_id: mainContactId,
          deal_id: dealId,
          text: p.text,
          amount: p.amount,
          currency: p.currency ?? "INR",
          kind: p.kind,
          evidence_ts_sec: p.ts_sec,
        })),
      ),
      "insert price mentions",
    );
  }

  // 5. Tasks (the promise ledger)
  const existing: { id: number; text: string; created_by: string; edited: boolean; status: string }[] =
    must(await db.from("tasks").select("id, text, created_by, edited, status").eq("meeting_id", mid), "load tasks") ?? [];
  const replaceable = existing.filter((t) => t.created_by === "ai" && !t.edited && t.status === "open");
  if (replaceable.length) {
    must(await db.from("tasks").delete().in("id", replaceable.map((t) => t.id)), "clear AI tasks");
  }
  const kept = existing.filter((t) => !replaceable.includes(t));
  const teamFor = (name: string) =>
    input.team.find((s) => s.id !== self.id && textSimilarity(`${s.first_name ?? ""} ${s.last_name ?? ""}`, name) >= 0.9);

  const taskRows = [];
  for (const p of ex.promises) {
    if (kept.some((t) => textSimilarity(t.text ?? "", p.text) >= 0.9)) continue;
    let direction = "they_owe";
    let ownerSales: number | null = null;
    let ownerContact: number | null = null;
    if (p.owner.kind === "self" || isSelfName(p.owner.name)) {
      direction = "i_owe";
      ownerSales = self.id;
    } else if (p.owner.kind === "team" && teamFor(p.owner.name)) {
      direction = "team";
      ownerSales = teamFor(p.owner.name)!.id;
    } else {
      ownerContact = contactFor(p.owner.name);
    }
    const contactId =
      direction === "they_owe" ? ownerContact ?? mainContactId : contactFor(p.counterparty) ?? mainContactId;
    const date = isoDate(p.due?.date);
    taskRows.push({
      text: p.text,
      type: p.type && p.type !== "none" ? p.type : null,
      contact_id: contactId,
      company_id: companyId,
      deal_id: dealId,
      meeting_id: mid,
      direction,
      owner_sales_id: ownerSales,
      owner_contact_id: ownerContact,
      priority: clamp(Math.round(p.priority || 2), 1, 3),
      status: "open",
      // 18:00 India time on the due day, the same convention as the seed and the Action items screen
      due_date: date ? `${date}T18:00:00+05:30` : null,
      due_source: date ? (p.due.source === "none" ? "inferred" : p.due.source) : "none",
      evidence_quote: p.evidence_quote,
      evidence_ts_sec: p.ts_sec,
      confidence: p.confidence,
      created_by: "ai",
      edited: false,
      sales_id: self.id,
    });
  }
  if (taskRows.length) must(await db.from("tasks").insert(taskRows), "insert tasks");

  // 6. Decisions
  const oldDecisions: { id: number; text: string; edited: boolean }[] =
    must(await db.from("meeting_decisions").select("id, text, edited").eq("meeting_id", mid), "load decisions") ?? [];
  must(await db.from("meeting_decisions").delete().eq("meeting_id", mid).eq("edited", false), "clear decisions");
  const keptDecisions = oldDecisions.filter((d) => d.edited);
  const newDecisions = ex.decisions.filter((d) => !keptDecisions.some((k) => textSimilarity(k.text, d.text) >= 0.9));
  if (newDecisions.length) {
    must(
      await db.from("meeting_decisions").insert(
        newDecisions.map((d) => ({ meeting_id: mid, text: d.text, evidence_quote: d.evidence_quote, evidence_ts_sec: d.ts_sec })),
      ),
      "insert decisions",
    );
  }

  // 7. Upsell
  const oldUpsell: { id: number; title: string; edited: boolean; status: string }[] =
    must(await db.from("upsell_opportunities").select("id, title, edited, status").eq("meeting_id", mid), "load upsell") ?? [];
  const upsellReplace = oldUpsell.filter((u) => !u.edited && u.status === "idea").map((u) => u.id);
  if (upsellReplace.length) must(await db.from("upsell_opportunities").delete().in("id", upsellReplace), "clear upsell");
  const keptUpsell = oldUpsell.filter((u) => !upsellReplace.includes(u.id));
  const newUpsell = ex.upsell.filter((u) => !keptUpsell.some((k) => textSimilarity(k.title, u.title) >= 0.9));
  if (newUpsell.length) {
    must(
      await db.from("upsell_opportunities").insert(
        newUpsell.map((u) => ({
          meeting_id: mid,
          company_id: companyId,
          contact_id: mainContactId,
          title: u.title,
          rationale: u.rationale,
          evidence_quote: u.evidence_quote,
          evidence_ts_sec: u.ts_sec,
          est_value: u.est_value,
          currency: u.currency ?? (u.est_value != null ? "INR" : null),
        })),
      ),
      "insert upsell",
    );
  }

  // Names that fit two people: ask the user instead of guessing
  for (const f of ex.name_flags ?? []) {
    proposals.push({ kind: "review_name", payload: { said: f.said, candidates: f.candidates }, summary: f.note || `Check who ${f.said} is` });
  }

  // 8. Events
  must(await db.from("extracted_events").delete().eq("meeting_id", mid), "clear events");
  if (ex.events.length) {
    must(
      await db.from("extracted_events").insert(
        ex.events.map((e) => ({
          meeting_id: mid,
          title: e.title,
          event_date: isoDate(e.date),
          is_approximate: e.approximate,
          contact_id: mainContactId,
          company_id: companyId,
        })),
      ),
      "insert events",
    );
  }

  // 9. Relationships (people graph edges)
  must(await db.from("relationships").delete().eq("source_meeting_id", mid).eq("created_by", "ai"), "clear relationships");
  const edges = new Map<string, Record<string, unknown>>();
  for (const id of uniquePresent) {
    edges.set(`self-${id}-met_with`, {
      from_contact_id: null,
      to_contact_id: id,
      kind: "met_with",
      strength: 0.6,
      source_meeting_id: mid,
      created_by: "ai",
    });
  }
  for (const r of ex.relationships) {
    const from = isSelfName(r.from) ? null : contactFor(r.from);
    const to = isSelfName(r.to) ? null : contactFor(r.to);
    if (to == null || (from == null && !isSelfName(r.from)) || from === to) {
      if (!(isSelfName(r.from) && isSelfName(r.to))) {
        proposals.push({
          kind: "add_relationship",
          payload: { from_name: r.from, to_name: r.to, kind: r.kind, from_contact_id: from, to_contact_id: to, evidence_quote: r.evidence_quote },
          summary: `${r.from} ${r.kind.replace(/_/g, " ")} ${r.to}`,
        });
      }
      continue;
    }
    edges.set(`${from}-${to}-${r.kind}`, {
      from_contact_id: from,
      to_contact_id: to,
      kind: r.kind,
      strength: r.kind === "introduced" || r.kind === "works_with" ? 0.7 : 0.5,
      source_meeting_id: mid,
      evidence_quote: r.evidence_quote,
      created_by: "ai",
    });
  }
  if (edges.size) must(await db.from("relationships").insert([...edges.values()]), "insert relationships");

  // 10. Status and follow-up suggestions
  if (ex.status_signal) {
    const cid = contactFor(ex.status_signal.contact) ?? mainContactId;
    const c = contacts.find((x) => x.id === cid);
    if (c && c.status !== ex.status_signal.suggested) {
      proposals.push({
        kind: "update_contact_status",
        payload: { contact_id: c.id, from: c.status, to: ex.status_signal.suggested, why: ex.status_signal.why },
        summary: `Set ${c.first_name ?? "contact"} status to ${ex.status_signal.suggested}`,
      });
    }
  }
  const fuDate = isoDate(ex.follow_up?.suggested_date);
  if (fuDate && mainContactId) {
    const c = contacts.find((x) => x.id === mainContactId);
    proposals.push({
      kind: "set_follow_up",
      payload: { contact_id: mainContactId, date: fuDate, reason: ex.follow_up?.reason ?? null },
      summary: `Follow up with ${c?.first_name ?? "them"} on ${fuDate}`,
    });
  }

  if (!edited.has("title") && isGenericTitle(meeting.title)) {
    const who = contacts.find((c) => c.id === mainContactId);
    const name = who ? `${who.first_name ?? ""} ${who.last_name ?? ""}`.trim() : "";
    const topic = ex.topics[0]?.title ?? "";
    const better = [name, topic].filter(Boolean).join(", ") || ex.one_liner.slice(0, 60);
    if (better && better !== meeting.title) {
      proposals.push({ kind: "rename_meeting", payload: { meeting_id: mid, title: better }, summary: `Rename this meeting to "${better}"` });
    }
  }

  must(await db.from("crm_change_proposals").delete().eq("meeting_id", mid).eq("status", "pending"), "clear proposals");
  // do not re-propose what the user already accepted or rejected
  const decided: { kind: string; summary: string | null }[] =
    must(await db.from("crm_change_proposals").select("kind, summary").eq("meeting_id", mid).neq("status", "pending"), "load decided proposals") ?? [];
  const fresh = proposals.filter((p) => !decided.some((d) => d.kind === p.kind && d.summary === p.summary));
  proposals.length = 0;
  proposals.push(...fresh);
  if (proposals.length) {
    must(
      await db.from("crm_change_proposals").insert(
        proposals.map((p) => ({ meeting_id: mid, kind: p.kind, payload: p.payload, summary: p.summary, status: "pending" })),
      ),
      "insert proposals",
    );
  }

  const link = {
    ...(edited.has("company_id") ? {} : { company_id: companyId }),
    ...(edited.has("deal_id") ? {} : { deal_id: dealId }),
  };
  if (Object.keys(link).length) must(await db.from("meetings").update(link).eq("id", mid), "link meeting");

  return {
    company_id: companyId,
    deal_id: dealId,
    main_contact_id: mainContactId,
    contact_ids: uniquePresent,
    tasks_created: taskRows.length,
    proposals: proposals.length,
    upsell: newUpsell.length + keptUpsell.length,
    people,
  };
}
