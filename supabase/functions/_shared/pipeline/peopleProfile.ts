// The contact step on its own (T20): used to backfill meetings that were processed before contacts filled
// themselves. It reuses data that is already stored (participants, the people the extraction proposed as contacts,
// Wispr's summary) and asks one cheap Haiku call to profile them from short transcript excerpts, then runs syncPeople.
import { normalizeName } from "./matching.ts";
import { isPersonName, normalizeRelationship, type PeopleResult, type PersonInfo, RELATIONSHIPS, syncPeople } from "./people.ts";
import type { PipelineContext } from "./types.ts";
import { arr, enm, nstr, obj, str } from "../prompts/schema.ts";
import { WRITING_RULES } from "../prompts/rules.ts";
import { must, noEmDash } from "./util.ts";

type Row = Record<string, any>; // deno-lint-ignore no-explicit-any

export const PROFILE_SYSTEM = `You fill in a CRM contact card for each person named, from short excerpts of a recorded business call. Use only what the excerpts and summary say. Leave a field null when it was not said. Never guess a phone number, email, LinkedIn address or city.

Fields: relationship is how the person relates to the CRM user's business (client = pays or is about to pay, prospect = a possible client in talks, partner = works alongside or refers work, peer = another creator or founder at the same level, vendor = sells to the user, mentor = advises the user, team = works for the user, other). role is the job title or what they do. company is their organisation. about is one short plain sentence on who they are and why they came up.

${WRITING_RULES}

Answer with the JSON only.`;

const profileSchema = obj({
  people: arr(
    obj({
      name: str("Exactly as given in the input"),
      relationship: enm([...RELATIONSHIPS]),
      role: nstr(),
      company: nstr(),
      phone: nstr(),
      email: nstr(),
      linkedin: nstr(),
      city: nstr(),
      about: nstr(),
    }),
  ),
});

/** Lines of the transcript that mention the person (by first name), shortened. */
export function excerptsFor(transcript: string, name: string, max = 5, width = 380): string[] {
  const first = normalizeName(name).split(" ")[0];
  if (!first || first.length < 2) return [];
  const out: string[] = [];
  for (const line of transcript.split("\n")) {
    if (normalizeName(line).split(" ").includes(first)) {
      out.push(line.replace(/\s+/g, " ").trim().slice(0, width));
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Everyone the stored data says was on the call or mentioned, without any model call. */
export async function peopleFromStored(ctx: PipelineContext, meetingId: number): Promise<PersonInfo[]> {
  const { db } = ctx;
  const proposals: Row[] = must(await db.from("crm_change_proposals").select("id, payload").eq("meeting_id", meetingId).eq("kind", "create_contact"), "load proposals") ?? [];
  const out: PersonInfo[] = [];
  for (const pr of proposals) {
    const d = pr.payload ?? {};
    const name = [d.first_name, d.last_name].filter(Boolean).join(" ").trim();
    if (!isPersonName(name)) continue;
    out.push({
      name,
      present: d.present !== false,
      role: d.title ?? null,
      company: d.company_name ?? null,
      email: d.email ?? null,
      city: d.city ?? null,
    });
  }
  return out;
}

export async function backfillMeetingPeople(ctx: PipelineContext, meetingId: number): Promise<PeopleResult & { skipped?: string }> {
  const { db } = ctx;
  const log = ctx.log ?? (() => {});
  const m: Row = must(await db.from("meetings").select("id, title, started_at, is_private, status, wispr_summary_md, summary_en, transcript_text, edited_fields, owner_sales_id").eq("id", meetingId).single(), "load meeting");
  const empty = { created: 0, updated: 0, met: 0, mentioned: 0, linked: 0, proposals: 0, contact_ids: [] as number[] };
  if (m.is_private || m.status === "private") return { ...empty, skipped: "private" };

  const team: Row[] = must(await db.from("sales").select("id, first_name, last_name, wispr_account_name, administrator"), "load sales") ?? [];
  const owner = team.find((s) => s.id === m.owner_sales_id) ?? team.find((s) => s.wispr_account_name) ?? team.find((s) => s.administrator) ?? team[0];
  if (!owner) throw new Error("No CRM user");
  const selfNames = [owner.wispr_account_name, owner.first_name, `${owner.first_name ?? ""} ${owner.last_name ?? ""}`.trim()].filter(Boolean);

  const base = await peopleFromStored(ctx, meetingId);
  const parts: Row[] = must(await db.from("meeting_participants").select("display_name, role, sales_id").eq("meeting_id", meetingId), "load participants") ?? [];
  const named = new Map<string, PersonInfo>();
  for (const p of base) named.set(normalizeName(p.name), p);
  for (const p of parts) {
    if (p.role === "self" || p.sales_id != null || !isPersonName(p.display_name)) continue;
    const k = normalizeName(p.display_name);
    if (!named.has(k)) named.set(k, { name: p.display_name, present: p.role !== "mentioned" });
    else named.get(k)!.present = named.get(k)!.present || p.role !== "mentioned";
  }
  const list = [...named.values()].filter((p) => !selfNames.some((s) => normalizeName(s) === normalizeName(p.name)));
  if (!list.length) return { ...empty, skipped: "nobody" };

  // one Haiku call: profile them from short excerpts
  const transcript: string = m.transcript_text ?? "";
  const blocks = list.map((p) => {
    const ex = excerptsFor(transcript, p.name);
    return `## ${p.name} (${p.present ? "on the call" : "only mentioned"})${p.role ? `, known role: ${p.role}` : ""}${p.company ? `, known company: ${p.company}` : ""}\n${ex.length ? ex.map((e) => `- ${e}`).join("\n") : "- (no excerpt)"}`;
  });
  const topics = ((m.summary_en?.topics ?? []) as { title: string }[]).map((t) => t.title).join("; ");
  const prompt = `Call: ${m.title} (${(m.started_at ?? "").slice(0, 10)})
What the call was about: ${m.summary_en?.one_liner ?? ""} ${topics ? `Topics: ${topics}` : ""}
Wispr summary: ${(m.wispr_summary_md ?? "").slice(0, 2500)}
The CRM user is ${owner.first_name ?? "the user"}.

People to profile, with lines of the transcript that mention them:
${blocks.join("\n\n")}`;

  let profiles: Row[] = [];
  try {
    const res = noEmDash(
      await ctx.llm({ model: "haiku", label: "people", system: PROFILE_SYSTEM, prompt: prompt.slice(0, 24000), schema: profileSchema, maxTokens: 4000 }),
    );
    profiles = (res?.people ?? []) as Row[];
  } catch (e) {
    log(`[${meetingId}] people profile failed, using stored data only: ${e instanceof Error ? e.message : e}`);
  }
  const people: PersonInfo[] = list.map((p) => {
    const pr = profiles.find((x) => normalizeName(x.name) === normalizeName(p.name));
    return {
      ...p,
      role: p.role ?? pr?.role ?? null,
      company: p.company ?? pr?.company ?? null,
      email: p.email ?? pr?.email ?? null,
      phone: pr?.phone ?? null,
      linkedin: pr?.linkedin ?? null,
      city: p.city ?? pr?.city ?? null,
      relationship: normalizeRelationship(pr?.relationship) === "other" ? null : normalizeRelationship(pr?.relationship),
      about: pr?.about ?? null,
    };
  });

  const result = await syncPeople({
    db,
    meeting: { id: meetingId, title: m.title, started_at: m.started_at, edited_fields: m.edited_fields ?? [] },
    self: { id: owner.id, names: selfNames },
    people,
    log,
  });
  // the extraction already proposed these people: they exist now, so close those proposals
  await db
    .from("crm_change_proposals")
    .update({ status: "auto_accepted", decided_at: new Date().toISOString() })
    .eq("meeting_id", meetingId)
    .eq("kind", "create_contact")
    .eq("status", "pending");
  return result;
}
