// Prompts and output schemas for the meeting pipeline (PRD 10.3).
import { arr, bool, enm, int, nint, nnum, nobj, nstr, num, obj, str } from "./schema.ts";
import { TRANSCRIPT_NOTES, WRITING_RULES } from "./rules.ts";

// 1. Gate (Haiku): privacy and meeting type from the title and Wispr's own summary, never the full transcript.

export const PRIVACY_SYSTEM = `You do two things for a recorded conversation, using only its title, participants and Wispr's own summary of it.

1. Decide whether it is a private, personal session that must never be processed by a business CRM.
Private means: therapy or counselling, couple or relationship sessions between partners, medical or health consultations about the user, family or household matters, or anything matching the user's privacy keywords.
Not private: business calls, client calls, sales, partnerships, coaching about work or content, hiring, internal team calls, creator or brand deals, incident reviews, technical or product updates, project status calls, even when they are friendly, mention family in passing, or use words like "relationship" for a client, partner or team relationship.

Judge by what most of the conversation is about, not by the title: a work-sounding title can hide a personal session, and a personal-sounding word does not make a work call private. Work topics (clients, deals, outages, bugs, deadlines, hiring, content, pricing) are never private. When unsure between personal and business, look at what most of the summary is about.

2. Pick the meeting type from the allowed list.

Answer with the JSON only.`;

export const privacySchema = (meetingTypes: string[]) =>
  obj({
    is_private: bool(),
    reason: str("One short sentence. Do not repeat sensitive details."),
    meeting_type: enm(meetingTypes.length ? meetingTypes : ["client-call", "internal", "other"]),
  });

export function privacyPrompt(input: {
  title: string;
  participants: string[];
  keywords: string[];
  summary: string | null;
  /** Only used when Wispr gave no summary. */
  excerpt?: string;
  meetingTypes: string[];
}): string {
  return `Title: ${input.title}
Participants: ${input.participants.join(", ") || "unknown"}
Privacy keywords: ${input.keywords.join(", ") || "none"}
Allowed meeting types: ${input.meetingTypes.join(", ") || "client-call, internal, other"}

${
  input.summary?.trim()
    ? `Wispr's summary of the conversation (may be in Hindi):\n"""\n${input.summary.slice(0, 4000)}\n"""`
    : `No summary. First part of the transcript:\n"""\n${input.excerpt ?? ""}\n"""`
}`;
}

// 3. Speaker check (Haiku): Wispr labels are often wrong, sometimes the client carries the user's account name.

export const SPEAKER_SYSTEM = `You check who is who in a call transcript recorded by Wispr Flow. The speaker labels are often wrong: sometimes the other person is labelled with the user's Wispr account name. Use names people call each other ("thanks the user", "Divi"), who introduces what, and who owns which business. Answer with the JSON only.`;

export const SPEAKER_SCHEMA = obj({
  self_label: nstr("The label whose lines are actually spoken by the CRM user, or null if the user does not speak"),
  others: arr(obj({ label: str(), name: nstr("Real name if clear from the transcript, else null") })),
  confident: bool(),
  reason: str(),
});

export function speakerPrompt(input: {
  userNames: string[];
  wisprAccountName: string | null;
  labels: string[];
  participants: string[];
  excerpt: string;
}): string {
  return `CRM user: ${input.userNames.join(" / ")}. Wispr account name: ${input.wisprAccountName ?? "unknown"}.
Speaker labels in the transcript: ${input.labels.join(", ")}
Known participants: ${input.participants.join(", ") || "unknown"}

Transcript excerpts:
"""
${input.excerpt}
"""`;
}

// 4. Extraction (Sonnet, one call)

const EXTRACT_FIELDS = `What to extract:
- meeting_type: one of the allowed meeting type values given in the input.
- language: "hi", "en" or "hi-en" for the call.
- one_liner: one English sentence on where things stand after the call.
- topics: 3 to 8 topics in call order, each with the timestamp where it starts and 1 to 4 short English bullets.
- promises: every commitment to do something after the call, by anyone. owner.kind is "self" for the CRM user, "participant" for someone on the call, "team" for the user's teammate who is not the user, "third_party" for someone not on the call. owner.name is the person's name ("You" for self). counterparty is who it is owed to. Write text owner first: "You will send the proposal with data needs and storage costs", "Lalitha will share the brochures". type is the kind of work. priority 1 is urgent or money-related, 2 normal, 3 nice to have. confidence 0 to 1. Skip vague pleasantries ("let's stay in touch") unless a concrete action is named. A promise needs evidence_quote and ts_sec.
- due: date as YYYY-MM-DD resolved from the meeting date when the speaker gave one ("tomorrow", "by Friday", "next week Monday"); source "explicit" for an exact day, "inferred" for a vague window ("this week": use the last working day of that week), "none" with date null when no time was said. phrase is the words used, or null.
- decisions: things agreed during the call.
- people: everyone present or mentioned by name (not the CRM user). present true if they spoke or attended. Include role (job title), company, email, phone, linkedin, city only when said. relationship is how they relate to the CRM user's business (client, prospect, partner, peer, vendor, mentor, team or other), null when unclear. about is one short plain sentence on who they are, from what was said.
- relationships: who introduced, referred, works with or reports to whom, using names as said. Use "You" for the CRM user.
- companies: organisations discussed as clients, prospects or partners (not tools like Google or Instagram unless they are the counterparty).
- deal: the business opportunity of this call, or null. stage is one of the allowed deal stage values. amount only if a price was agreed or clearly proposed.
- price_mentions: every money amount said about this business (floor, ask, offer, budget, other), with the spoken text, the amount as a number and the currency.
- upsell: further work the client could buy later that came up (parked phase 2, extra services, related needs), with why.
- events: dated events mentioned (visits, launches, deadlines, festivals) with the date if known.
- follow_up: when the user should next follow up and why, or null.
- status_signal: how warm the main external person is after this call (hot, warm, cold) and why, or null.
- constraints: data, privacy, budget or technical constraints the client raised, short English phrases (these become the "Data and constraints" branch of the mind map).
- Names: always write people by full name (owner names, counterparties, people, relationships), taken from the participants, the team roster and the transcript. Two people can share a first name on opposite sides of the call (for example a teammate and a client both called Zubin): decide who is meant from the company, role and what was said, never merge them and never guess. If you cannot tell which person a first name means, keep the name as said and list it in name_flags with the candidate full names.
- name_flags: first names you could not tie to one person (said, candidates, note). Empty when every name is clear.`;

export const EXTRACT_SYSTEM = `You turn a recorded business call into structured CRM data for the user's CRM (Wispr CRM). You extract only what was actually said. Every promise, decision and upsell must carry a short evidence quote and the timestamp where it was said.

${WRITING_RULES}

${TRANSCRIPT_NOTES}

${EXTRACT_FIELDS}`;

export function extractSchema(meetingTypes: string[], dealStages: string[]) {
  return obj({
    meeting_type: enm(meetingTypes.length ? meetingTypes : ["client-call", "internal", "other"]),
    language: enm(["hi", "en", "hi-en"]),
    one_liner: str(),
    topics: arr(obj({ title: str(), ts_sec: nint(), bullets: arr(str()) })),
    promises: arr(
      obj({
        text: str("Owner first, for example: You will send the proposal by Friday"),
        owner: obj({ kind: enm(["self", "participant", "team", "third_party"]), name: str() }),
        counterparty: nstr(),
        due: obj({ date: nstr("YYYY-MM-DD or null"), source: enm(["explicit", "inferred", "none"]), phrase: nstr() }),
        priority: int("1, 2 or 3"),
        type: enm(["email", "doc", "proposal", "call", "meeting", "follow-up", "ship", "none"]),
        evidence_quote: str(),
        ts_sec: nint(),
        confidence: num(),
      }),
    ),
    decisions: arr(obj({ text: str(), evidence_quote: str(), ts_sec: nint() })),
    people: arr(
      obj({
        name: str(),
        role: nstr(),
        company: nstr(),
        present: bool(),
        email: nstr(),
        city: nstr(),
        phone: nstr(),
        linkedin: nstr(),
        relationship: nstr(),
        about: nstr(),
      }),
    ),
    relationships: arr(
      obj({
        from: str(),
        to: str(),
        kind: enm(["met_with", "introduced", "works_with", "reports_to", "referred", "knows", "mentioned"]),
        evidence_quote: str(),
      }),
    ),
    companies: arr(obj({ name: str(), sector: nstr(), size_hint: nstr(), description: nstr() })),
    deal: nobj({
      name: str(),
      stage: enm(dealStages.length ? dealStages : ["lead", "discovery", "proposal-owed", "negotiating", "won", "lost"]),
      amount: nnum(),
      currency: nstr(),
    }),
    price_mentions: arr(
      obj({
        text: str(),
        amount: nnum(),
        currency: nstr(),
        kind: enm(["floor", "ask", "offer", "budget", "other"]),
        ts_sec: nint(),
      }),
    ),
    upsell: arr(
      obj({
        title: str(),
        rationale: str(),
        evidence_quote: str(),
        ts_sec: nint(),
        est_value: nnum(),
        currency: nstr(),
      }),
    ),
    events: arr(obj({ title: str(), date: nstr("YYYY-MM-DD or null"), approximate: bool() })),
    follow_up: nobj({ suggested_date: nstr("YYYY-MM-DD or null"), reason: str() }),
    status_signal: nobj({ contact: str(), suggested: enm(["hot", "warm", "cold"]), why: str() }),
    constraints: arr(str()),
    name_flags: arr(obj({ said: str(), candidates: arr(str()), note: str() })),
  });
}

export function extractPrompt(input: {
  title: string;
  meetingDateLocal: string;
  timezone: string;
  durationMin: number | null;
  speakers: string[];
  crmContext: string;
  wisprSummary: string | null;
  transcript: string;
}): string {
  return `Meeting: ${input.title}
Meeting date: ${input.meetingDateLocal} (${input.timezone})
Duration: ${input.durationMin ?? "unknown"} minutes
Speakers: ${input.speakers.join("; ")}

What the CRM already knows:
${input.crmContext}

Wispr's own summary (may be in Hindi, use only as a hint):
"""
${(input.wisprSummary ?? "none").slice(0, 6000)}
"""

Transcript:
"""
${input.transcript}
"""`;
}

// 6. Scorecard (Sonnet)

const SCORECARD_OUTPUT = `Output:
- dims: one entry per rubric criterion key, score 0 to 10, why in one short line.
- moments: 8 to 12 key moments in time order. t_sec from the transcript. sentiment is the OTHER side's mood from -2 (angry or blocked) to +2 (excited). kind is one of interest, hesitation, objection, pricing, commitment, rapport, confusion, anger. note is one short line, evidence_quote the words said.
- hesitations: up to 3 places the other side hesitated or objected, short lines.
- coaching: exactly 3 specific tips for the user's next call with them.
- reflection_question: one question for the user to think about before the next call.
- next_step_locked: true only if a dated, owned next step was agreed. next_step_date YYYY-MM-DD or null.
- price_discussed: true if money (budget, price, fee, floor, range) was discussed at all.
Talk ratios and question counts are computed by code and given to you as facts; do not recompute them.`;

export const SCORECARD_SYSTEM = `You are a sales and client-call coach. You score one recorded call for the CRM user ("you") against a rubric, with evidence. Be specific and fair: a high score needs evidence in the transcript, a low score needs a concrete reason.

${WRITING_RULES}

${TRANSCRIPT_NOTES}

${SCORECARD_OUTPUT}`;

export function scorecardSchema(criteriaKeys: string[]) {
  return obj({
    dims: arr(obj({ key: enm(criteriaKeys), score: int("0 to 10"), why: str() })),
    moments: arr(
      obj({
        t_sec: int(),
        sentiment: int("-2 to 2"),
        kind: enm(["interest", "hesitation", "objection", "pricing", "commitment", "rapport", "confusion", "anger"]),
        note: str(),
        evidence_quote: str(),
      }),
    ),
    hesitations: arr(str()),
    coaching: arr(str()),
    reflection_question: str(),
    next_step_locked: bool(),
    next_step_date: nstr("YYYY-MM-DD or null"),
    price_discussed: bool(),
  });
}

export function scorecardPrompt(input: {
  title: string;
  meetingType: string;
  meetingDateLocal: string;
  rubric: { key: string; label: string; description: string; weight: number }[];
  talkFacts: string;
  transcript: string;
}): string {
  return `Meeting: ${input.title} (${input.meetingType}), ${input.meetingDateLocal}

Rubric:
${input.rubric.map((c) => `- ${c.key} (${c.label}, weight ${c.weight}): ${c.description}`).join("\n")}

Facts computed from the transcript:
${input.talkFacts}

Transcript:
"""
${input.transcript}
"""`;
}

// 7. Recap page text and follow-up email (Sonnet)

const RECAP_RULES = `Hard rules for anything the client sees:
- Never mention internal notes, scores, coaching, hesitations, objections, pricing strategy, floors, upsell rationale or how warm the lead is.
- Only state facts from the call. Do not promise anything the user did not promise.
- Write in the requested client language.

Output:
- where_we_are: 3 to 5 short lines summarising where things stand, written to the client ("We agreed...", "You shared...").
- useful_extra: one genuinely useful resource, idea or short case study for the client, based on what they said, as {title, body} with body under 60 words. A soft, helpful touch, never a sales pitch. Null if nothing fits.
- email_subject and email_body_md: a follow-up email from the user to the client. Greet by first name, thank them, 2 to 4 lines on what was agreed, the user's promises with dates, what is needed from them, then the recap link placeholder exactly as {{recap_link}} on its own line, then (only when a booking link exists) the placeholder {{booking_link}} on its own line, and sign off with the user's first name. Markdown, no headings.`;

export const RECAP_SYSTEM = `You write the client-facing follow-up after a call: a short recap page and a follow-up email, sent in the user's name. Warm, clear, brief, professional. Never pushy.

${WRITING_RULES}

${RECAP_RULES}`;

export const RECAP_SCHEMA = obj({
  where_we_are: arr(str()),
  useful_extra: nobj({ title: str(), body: str() }),
  email_subject: str(),
  email_body_md: str(),
});

export function recapPrompt(input: {
  userName: string;
  clientNames: string[];
  clientLanguage: string;
  meetingTitle: string;
  meetingDateLocal: string;
  oneLiner: string;
  topics: string;
  iWillSend: string[];
  needFromYou: string[];
  decisions: string[];
  clientContext: string;
  hasBookingLink: boolean;
}): string {
  return `User (sender): ${input.userName}
Booking link: ${input.hasBookingLink ? "yes, use {{booking_link}}" : "none, do not mention booking or scheduling links"}
Client: ${input.clientNames.join(", ") || "the client"}
Client language: ${input.clientLanguage}
Call: ${input.meetingTitle} on ${input.meetingDateLocal}
Where things stand: ${input.oneLiner}
Topics:
${input.topics}

The user's promises:
${input.iWillSend.map((t) => `- ${t}`).join("\n") || "- none"}

Needed from the client:
${input.needFromYou.map((t) => `- ${t}`).join("\n") || "- none"}

Decisions:
${input.decisions.map((t) => `- ${t}`).join("\n") || "- none"}

What the client cares about (for the useful extra only):
${input.clientContext}`;
}

// 4 + 6 + 7. One Sonnet call: extraction, scorecard judgement and recap draft share one pass over the transcript.

export const COMBINED_SYSTEM = `You process one recorded business call for the user's CRM (Wispr CRM) in a single pass and return ONE JSON object with three parts: the CRM data (top-level fields), "scorecard" and "recap". The transcript is the only source of truth. Every promise, decision and upsell must carry a short evidence quote and the timestamp where it was said, taken from the transcript.

${WRITING_RULES}

${TRANSCRIPT_NOTES}

PART 1, the CRM data (top-level fields).
${EXTRACT_FIELDS.replace(/- meeting_type:[^\n]*\n/, "")}

PART 2, "scorecard": you are also a sales and client-call coach. Score the call for the CRM user ("you") against the rubric given in the input, with evidence. Be specific and fair: a high score needs evidence in the transcript, a low score needs a concrete reason.
${SCORECARD_OUTPUT.replace(/^Output:\n/, "")}

PART 3, "recap": you also write the client-facing follow-up after the call, in the user's name: a short recap page and a follow-up email. Warm, clear, brief, professional. Never pushy. Base it on the promises and decisions you extracted in part 1.
${RECAP_RULES}`;

/** Added to the combined call when the user asks for a deeper analysis (T22). Same output shape, much more detail. */
export const DEEP_BRIEF = `DEEPER ANALYSIS. The user asked for the most comprehensive pass over this call, so go well beyond a normal summary while keeping the same JSON shape:
- topics: cover every subject discussed, 8 to 20 topics in call order, each with 4 to 10 detailed bullets (what was asked, what was explained or advised, examples, numbers, reasons, objections, conclusions). No topic left out because it was short.
- promises: capture every commitment, including small ones, conditional ones ("if X then I will Y") and ones made by third parties, each with its evidence quote and timestamp.
- price_mentions: every number said about money, quantity, size, time or targets (budgets, fees, ranges, discounts, counts, percentages, dates), with the spoken text.
- decisions, people, relationships, companies, events, constraints: list everything that was said, not only the headline items.
- upsell: every further need or interest that came up, including hints.
- one_liner and the recap stay short and client-safe as before; the extra depth goes into topics, promises, numbers and decisions.
Be exhaustive but never invent: every item still needs a real quote and timestamp from the transcript.`;

export function combinedSchema(input: { dealStages: string[]; rubricKeys: string[] }) {
  const base = extractSchema(["x"], input.dealStages) as { properties: Record<string, Record<string, unknown>> };
  const props: Record<string, Record<string, unknown>> = { ...base.properties };
  delete props.meeting_type;
  props.scorecard = scorecardSchema(input.rubricKeys);
  props.recap = RECAP_SCHEMA;
  return obj(props);
}

export function combinedPrompt(input: {
  title: string;
  meetingType: string;
  meetingDateLocal: string;
  timezone: string;
  durationMin: number | null;
  speakers: string[];
  crmContext: string;
  wisprSummary: string | null;
  rubric: { key: string; label: string; description: string; weight: number }[];
  talkFacts: string;
  recapFacts: string;
  transcript: string;
  deep?: boolean;
}): string {
  return `Meeting: ${input.title} (${input.meetingType})
Meeting date: ${input.meetingDateLocal} (${input.timezone})
Duration: ${input.durationMin ?? "unknown"} minutes
Speakers: ${input.speakers.join("; ")}

What the CRM already knows:
${input.crmContext}

Wispr's own summary (may be in Hindi, use only as a hint):
"""
${(input.wisprSummary ?? "none").slice(0, 6000)}
"""

Scorecard rubric:
${input.rubric.map((c) => `- ${c.key} (${c.label}, weight ${c.weight}): ${c.description}`).join("\n")}

Facts computed from the transcript:
${input.talkFacts}

Recap setup:
${input.recapFacts}
${input.deep ? `\n${DEEP_BRIEF}\n` : ""}
Transcript:
"""
${input.transcript}
"""`;
}

// Chunk translation for embeddings (Haiku)

// The English text is only used to find the right passage (gte-small reads English). Answers and quotes always come from the
// original transcript text, so this is a compact English rendering, not a line by line translation.
export const TRANSLATE_SYSTEM = `Write a compact English rendering of each numbered transcript passage (Hindi, Hinglish or mixed), for search. Keep every name, company, number, money amount (convert "4 lakh" to "4 lakh (400,000)"), date, decision, promise, question and objection, and who said it. Drop greetings, fillers, repetition and small talk. Aim for about half the length of the original. One plain paragraph per passage, no timestamps. Never use the em dash character. Return one rendering per input, same order.`;

export const TRANSLATE_SCHEMA = obj({ translations: arr(str()) });

// 1b. Split gate (Haiku): did Wispr record two back-to-back calls as one meeting?

export const SPLIT_SYSTEM = `Wispr Flow sometimes records two back-to-back calls as one meeting. You get short excerpts around places where one call may end and another begin (a goodbye followed by a new greeting), plus the calendar events when known.
Decide whether the recording really holds two separate calls: the first call is closed with a goodbye, and the next lines greet a different person or a new group and start a new topic.
Not two calls: a goodbye in the middle of one conversation, a person leaving or joining the same call, a short side chat, "hello, can you hear me" after a connection drop, or the same people carrying on with the same topic.
Pick the turn number where the second call starts (the first greeting line of the new call), taken only from the numbers shown. Answer with the JSON only.`;

export const SPLIT_SCHEMA = obj({
  two_calls: bool(),
  second_call_starts_at: nint("Turn number from the excerpts where the second call starts, null when one call"),
  second_title: nstr("Short title for the second call from who and what it is about, null when one call"),
  reason: str("One short sentence."),
});

export function splitPrompt(input: {
  title: string;
  participants: string[];
  events: { title: string | null; starts_at: string | null; ends_at: string | null }[];
  excerpts: { turn: number; speaker: string | null; text: string }[][];
}): string {
  const windows = input.excerpts
    .map((w) => w.map((t) => `#${t.turn} ${t.speaker ?? "?"}: ${t.text}`).join("\n"))
    .join("\n...\n");
  return `Title: ${input.title}
Participants listed by Wispr: ${input.participants.join(", ") || "unknown"}
Calendar events overlapping the recording: ${input.events.map((e) => `${e.title ?? "untitled"} (${e.starts_at ?? "?"} to ${e.ends_at ?? "?"})`).join("; ") || "none known"}

Excerpts (turn number, speaker, text):
"""
${windows}
"""`;
}
