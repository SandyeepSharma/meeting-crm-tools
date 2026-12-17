import { describe, expect, it } from "vitest";
import { detectLanguage, parseTimestamp, parseTranscript, segmentsForPrompt } from "./transcript.ts";
import { jaroWinkler, matchCompany, matchContact, normalizeName } from "./matching.ts";
import { computeTalkStats, countQuestions } from "./talkStats.ts";
import { generateToken, isValidToken, networkStrength, noEmDash, strengthLabel } from "./util.ts";
import { chunkSegments } from "./chunks.ts";
import { buildMindmap } from "./mindmap.ts";
import { resolveSpeakers } from "./speakers.ts";
import { applyAliasesToExtraction, buildAliases, knownFactsBlock, memKey, pastContextBlock, typeRuleFor, type MemoryRow } from "./memory.ts";
import { chooseDeal, isGenericTitle, linkCompany } from "./crm.ts";
import { allowlistRecap } from "./recap.ts";
import { matchesPrivacyKeyword } from "./ingest.ts";
import { combinedPrompt, combinedSchema, PRIVACY_SYSTEM, privacyPrompt, privacySchema, TRANSLATE_SYSTEM } from "../prompts/pipeline.ts";
import { findContact, parseRange, routeAsk } from "../../wispr-ai/askRouter.ts";

describe("transcript parsing", () => {
  it("parses timestamp-first lines with continuation lines", () => {
    const segs = parseTranscript(
      "[00:00:05] Rahul: Hello Lalitha, kaise ho?\n[00:00:09] Lalitha Iyer: Main theek hoon.\nAap batao.\n[00:01:02] Rahul: Let's start.",
    );
    expect(segs).toHaveLength(3);
    expect(segs[0]).toMatchObject({ speaker: "Rahul", start_sec: 5, end_sec: 9 });
    expect(segs[1].text).toBe("Main theek hoon. Aap batao.");
    expect(segs[2].start_sec).toBe(62);
  });

  it("parses speaker (timestamp) lines and header lines", () => {
    const a = parseTranscript("Pooja (02:10): We pay per reel.\nRahul (02:30): Got it.");
    expect(a.map((s) => [s.speaker, s.start_sec])).toEqual([["Pooja", 130], ["Rahul", 150]]);
    const b = parseTranscript("Speaker 1  00:00:03\nNamaste ji\nSpeaker 2  00:00:07\nHaan bolo");
    expect(b.map((s) => [s.speaker, s.start_sec, s.text])).toEqual([
      ["Speaker 1", 3, "Namaste ji"],
      ["Speaker 2", 7, "Haan bolo"],
    ]);
  });

  it("estimates times from character position when there are no timestamps", () => {
    const segs = parseTranscript("Rahul: " + "a".repeat(100) + "\nDev: " + "b".repeat(100), 600);
    expect(segs[0].start_sec).toBe(0);
    expect(segs[1].start_sec).toBe(300);
    expect(segs[1].end_sec).toBeLessThanOrEqual(600);
  });

  it("merges consecutive untimed lines from the same speaker", () => {
    const segs = parseTranscript("Rahul: one\nRahul: two\nDev: three");
    expect(segs).toHaveLength(2);
    expect(segs[0].text).toBe("one two");
  });

  it("reads clock strings", () => {
    expect(parseTimestamp("1:02:03")).toBe(3723);
    expect(parseTimestamp("02:03")).toBe(123);
  });

  it("detects Hindi, Hinglish and English", () => {
    expect(detectLanguage("मैं कल प्रपोज़ल भेज दूंगा, ब्रोशर गोपनीय हैं")).toBe("hi");
    expect(detectLanguage("Haan bhai, proposal kal tak bhej dunga, tum brochures share karo na")).toBe("hi-en");
    expect(detectLanguage("I will send the proposal tomorrow with the storage costs.")).toBe("en");
  });

  it("formats segments for prompts with resolved names", () => {
    const out = segmentsForPrompt([{ speaker: "Rahul", start_sec: 65, end_sec: 70, text: "Hi" }], () => "Rahul (you)");
    expect(out).toBe("[01:05] Rahul (you): Hi");
  });
});

describe("contact matching", () => {
  const contacts = [
    { id: 1, first_name: "Lalitha", last_name: "Iyer", company_id: 1, email_jsonb: [{ email: "s@annapurna bakers.in" }] },
    { id: 2, first_name: "Siddharth", last_name: "Sethi", company_id: null, email_jsonb: [] },
    { id: 3, first_name: "Dev", last_name: "", company_id: 9, email_jsonb: [], linkedin_url: "https://www.linkedin.com/in/dev/" },
    { id: 4, first_name: "Dev", last_name: "Mehta", company_id: 5, email_jsonb: [] },
  ];

  it("matches by email first", () => {
    expect(matchContact({ name: "Someone Else", email: "S@Annapurna Bakers.in" }, contacts)?.contact.id).toBe(1);
  });

  it("matches by LinkedIn", () => {
    expect(matchContact({ name: "R", linkedin: "linkedin.com/in/dev" }, contacts)?.contact.id).toBe(3);
  });

  it("matches fuzzy full names at Jaro-Winkler 0.92 or more", () => {
    expect(jaroWinkler("lalitha iyer", "lalitha iyar")).toBeGreaterThanOrEqual(0.92);
    const m = matchContact({ name: "Lalitha Iyar" }, contacts);
    expect(m?.contact.id).toBe(1);
    expect(m?.method).toBe("name");
  });

  it("prefers the same company and refuses ambiguous first names", () => {
    expect(matchContact({ name: "Dev" }, contacts, 5)?.contact.id).toBe(4);
    // a different last name never matches; a first-name-only contact ("Dev") may
    expect(matchContact({ name: "Dev Kapoor" }, contacts.filter((c) => c.id === 4))).toBeNull();
    expect(matchContact({ name: "Dev Kapoor" }, contacts.filter((c) => c.id === 3))?.method).toBe("first_name");
    const twoRohans = contacts.filter((c) => c.id === 4).concat([{ id: 5, first_name: "Dev", last_name: "Shah", company_id: null, email_jsonb: [] }]);
    expect(matchContact({ name: "Dev" }, twoRohans)).toBeNull();
  });

  it("does not match unrelated names", () => {
    expect(matchContact({ name: "Pallavi" }, contacts)).toBeNull();
  });

  it("strips honorifics and punctuation", () => {
    expect(normalizeName("Mr. Siddharth Sethi ji")).toBe("siddharth sethi");
    expect(matchContact({ name: "Siddharth Sethi ji" }, contacts)?.contact.id).toBe(2);
  });

  it("matches companies ignoring legal suffixes", () => {
    const companies = [{ id: 1, name: "Annapurna Bakers" }, { id: 2, name: "Udaan Learning" }];
    expect(matchCompany("Annapurna Bakers Pvt Ltd", companies)?.id).toBe(1);
    expect(matchCompany("Udaan Learning", companies)?.id).toBe(2);
    expect(matchCompany("Chakra Cycles", companies)).toBeNull();
  });
});

describe("talk stats", () => {
  const segs = [
    { speaker: "Rahul", start_sec: 0, end_sec: 20, text: "What is your budget? Kitna kharcha karna hai." },
    { speaker: "Lalitha", start_sec: 20, end_sec: 80, text: "We have not decided. Brochures are confidential." },
    { speaker: "Rahul", start_sec: 80, end_sec: 90, text: "Okay. So how many users will log in" },
    { speaker: "Rahul", start_sec: 90, end_sec: 100, text: "I will send the proposal." },
  ];

  it("counts questions by question marks and question words in English and Hinglish", () => {
    expect(countQuestions("What is your budget? Kitna kharcha karna hai.")).toBe(2);
    expect(countQuestions("Okay. So how many users will log in")).toBe(1);
    expect(countQuestions("I will send it.")).toBe(0);
  });

  it("computes talk share, questions and the longest monologue per speaker", () => {
    const rows = computeTalkStats(segs, (l) => l === "Rahul");
    const me = rows.find((r) => r.is_self)!;
    const them = rows.find((r) => !r.is_self)!;
    expect(me.pct).toBe(40);
    expect(them.pct).toBe(60);
    expect(me.questions).toBe(3);
    expect(me.longest_monologue_sec).toBe(20);
    expect(them.longest_monologue_sec).toBe(60);
  });
});

describe("tokens and network strength", () => {
  it("generates unguessable 32 char url-safe tokens", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const t = generateToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(isValidToken(t)).toBe(true);
      seen.add(t);
    }
    expect(seen.size).toBe(500);
    expect(isValidToken("short")).toBe(false);
    expect(isValidToken("a".repeat(31) + "!")).toBe(false);
  });

  it("follows the 0.45 recency + 0.35 frequency + 0.20 reciprocity formula", () => {
    expect(networkStrength({ daysSinceLastMet: 2, meetingsLast90: 6, dueTotal: 4, dueDone: 4 })).toBe(1);
    expect(networkStrength({ daysSinceLastMet: null, meetingsLast90: 0, dueTotal: 0, dueDone: 0 })).toBe(0.1);
    // 3 calls in 8 days, met yesterday, 1 of 2 due promises kept
    expect(networkStrength({ daysSinceLastMet: 1, meetingsLast90: 3, dueTotal: 2, dueDone: 1 })).toBe(0.725);
    // recency decays linearly from day 7 to day 90
    expect(networkStrength({ daysSinceLastMet: 48.5, meetingsLast90: 0, dueTotal: 0, dueDone: 0 })).toBe(0.325);
    expect(networkStrength({ daysSinceLastMet: 120, meetingsLast90: 0, dueTotal: 0, dueDone: 0 })).toBe(0.1);
    expect(strengthLabel(0.7)).toBe("High");
    expect(strengthLabel(0.4)).toBe("Medium");
    expect(strengthLabel(0.1)).toBe("Low");
  });
});

describe("chunks, mind map, speakers, recap allowlist", () => {
  it("chunks by speaker turns into about 300 token windows with overlap", () => {
    const segs = Array.from({ length: 40 }, (_, i) => ({
      speaker: i % 2 ? "A" : "B",
      start_sec: i * 10,
      end_sec: i * 10 + 10,
      text: "word ".repeat(80),
    }));
    const chunks = chunkSegments(segs);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks[0].start_sec).toBe(0);
    expect(chunks[1].start_sec).toBeLessThan(chunks[0].end_sec); // overlap
    expect(chunks[chunks.length - 1].end_sec).toBe(400);
  });

  it("builds a deterministic mind map", () => {
    const ex = {
      one_liner: "Proposal owed",
      topics: [{ title: "Map tool", ts_sec: 10, bullets: [] }],
      decisions: [{ text: "No prices on the tool", evidence_quote: "", ts_sec: 1 }],
      people: [{ name: "Lalitha", role: "Owner", company: "Annapurna Bakers", present: true, email: null, city: null }],
      companies: [{ name: "Annapurna Bakers", sector: "Real estate", size_hint: null, description: null }],
      promises: [{ text: "You will send the proposal" }],
      upsell: [{ title: "Vendor costing database" }],
      follow_up: null,
      constraints: ["Brochures are confidential"],
    };
    // deno-lint-ignore no-explicit-any
    const a = buildMindmap("Annapurna Bakers", ex as any, ["Data privacy"]);
    // deno-lint-ignore no-explicit-any
    const b = buildMindmap("Annapurna Bakers", ex as any, ["Data privacy"]);
    expect(a).toEqual(b);
    const kinds = new Set(a.nodes.map((n) => n.kind));
    for (const k of ["core", "client", "scope", "decision", "data", "promise", "hesitation", "upsell"]) expect(kinds.has(k)).toBe(true);
    expect(a.edges.every((e) => a.nodes.some((n) => n.id === e.from) && a.nodes.some((n) => n.id === e.to))).toBe(true);
  });

  it("maps the Wispr account name to the CRM user", () => {
    const res = resolveSpeakers(
      ["Rahul", "Speaker 2"],
      [
        { id: 1, display_name: "Rahul Deshmukh", speaker_label: "Rahul", contact_id: null, sales_id: 1, role: "self" },
        { id: 2, display_name: "Pooja", speaker_label: null, contact_id: 12, sales_id: null, role: "attendee" },
      ],
      { sales_id: 1, names: ["Rahul", "Rahul", "Rahul Deshmukh"] },
    );
    expect(res.get("Rahul")?.is_self).toBe(true);
    expect(res.get("Speaker 2")).toMatchObject({ contact_id: 12, confidence: "medium" });
  });

  it("never marks two labels as you", () => {
    const res = resolveSpeakers(["Rahul", "Divya"], [], { sales_id: 1, names: ["Rahul", "Rahul", "Rahul Deshmukh"] });
    expect([...res.values()].filter((r) => r.is_self).map((r) => r.label)).toEqual(["Rahul"]);
  });

  it("keeps only allowlisted recap fields", () => {
    const c = allowlistRecap({
      brand_name: "Rahul",
      call_date: "25 Nov",
      where_we_are: ["a"],
      i_will_send: [{ task_id: 1, text: "x", due_date: "2026-11-26T00:00:00Z", evidence_quote: "secret" }],
      need_from_you: [],
      decisions: [],
      useful_extra: null,
      booking_url: null,
      suggested_slots: [],
      show_footer: true,
      score: 72,
      hesitations: ["internal"],
    });
    expect(Object.keys(c).sort()).toEqual(
      ["booking_url", "brand_name", "call_date", "decisions", "i_will_send", "need_from_you", "show_footer", "suggested_slots", "useful_extra", "where_we_are"].sort(),
    );
    expect(c.i_will_send[0]).toEqual({ task_id: 1, text: "x", due_date: "2026-11-26" });
  });

  it("removes em dashes from model text", () => {
    expect(noEmDash({ a: "One — two", b: ["x—y"] })).toEqual({ a: "One, two", b: ["x, y"] });
  });

  it("flags private titles by keyword", () => {
    expect(matchesPrivacyKeyword("Therapy appointment", ["therapy"])).toBe("therapy");
    expect(matchesPrivacyKeyword("Annapurna Bakers meeting", ["therapy", "family"])).toBeNull();
  });
});

describe("gate prompt (T08, T09)", () => {
  const base = { title: "Incident and Technical Update", participants: ["Rahul"], keywords: ["therapy", "family"], meetingTypes: ["client-call", "internal"] };

  it("sends the Wispr summary and never the transcript when there is a summary", () => {
    const p = privacyPrompt({ ...base, summary: "Outage review with the dev team", excerpt: "SECRET TRANSCRIPT TEXT" });
    expect(p).toContain("Outage review with the dev team");
    expect(p).not.toContain("SECRET TRANSCRIPT TEXT");
  });

  it("falls back to a short excerpt only when Wispr gave no summary", () => {
    expect(privacyPrompt({ ...base, summary: "  ", excerpt: "EXCERPT" })).toContain("EXCERPT");
  });

  it("keeps work topics out of private and personal topics in", () => {
    for (const w of ["incident", "technical", "outage", "client", "hiring"]) expect(PRIVACY_SYSTEM).toContain(w);
    for (const w of ["therapy", "couple", "medical", "family"]) expect(PRIVACY_SYSTEM).toContain(w);
    expect(PRIVACY_SYSTEM).toMatch(/not by the title/);
  });

  it("asks for the meeting type in the same answer", () => {
    const sch = privacySchema(["client-call", "internal"]) as { properties: Record<string, { enum?: string[] }> };
    expect(sch.properties.meeting_type.enum).toEqual(["client-call", "internal"]);
    expect(Object.keys(sch.properties)).toEqual(["is_private", "reason", "meeting_type"]);
  });
});

describe("combined call (T08)", () => {
  it("has the extraction fields, a scorecard limited to the rubric keys and a recap, and no meeting type", () => {
    const sch = combinedSchema({ dealStages: ["lead"], rubricKeys: ["discovery", "next_step"] }) as {
      properties: Record<string, { properties?: Record<string, unknown>; items?: { properties: { dims: unknown } } }>;
      required: string[];
    };
    expect(sch.properties.meeting_type).toBeUndefined();
    for (const k of ["promises", "decisions", "price_mentions", "scorecard", "recap"]) expect(sch.required).toContain(k);
    expect(Object.keys(sch.properties.scorecard.properties ?? {})).toContain("moments");
    expect(Object.keys(sch.properties.recap.properties ?? {})).toEqual(["where_we_are", "useful_extra", "email_subject", "email_body_md"]);
    expect(JSON.stringify(sch.properties.scorecard)).toContain('"enum":["discovery","next_step"]');
  });

  it("sends the transcript once", () => {
    const p = combinedPrompt({
      title: "Call", meetingType: "client-call", meetingDateLocal: "2026-12-01", timezone: "Asia/Kolkata", durationMin: 10,
      speakers: ["A = you"], crmContext: "x", wisprSummary: null, rubric: [], talkFacts: "t", recapFacts: "r", transcript: "[00:01] A: UNIQUE-LINE",
    });
    expect(p.split("UNIQUE-LINE")).toHaveLength(2);
  });

  it("asks for a compact English rendering for search instead of a full translation", () => {
    expect(TRANSLATE_SYSTEM).toMatch(/compact/);
  });
});

describe("ask router (T08)", () => {
  // minimal chainable fake of the supabase-js query builder: filters are ignored, rows are preset per table
  const fakeDb = (rows: Record<string, unknown[]>) =>
    ({
      from: (table: string) => {
        const b: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "or", "order", "limit"]) b[m] = () => b;
        b.then = (res: (v: unknown) => unknown) => res({ data: rows[table] ?? [], error: null });
        return b;
      },
    }) as never;
  const contacts = [
    { id: 2, first_name: "Siddharth", last_name: "Sethi" },
    { id: 3, first_name: "Lalitha", last_name: "Iyer" },
  ];

  it("parses ranges", () => {
    expect(parseRange("how many times this month", "2026-12-09")).toMatchObject({ from: "2026-12-01", to: "2026-12-09" });
    expect(parseRange("last month", "2026-01-15")).toMatchObject({ from: "2025-12-01", to: "2025-12-31" });
    expect(parseRange("in the last 10 days", "2026-12-09")).toMatchObject({ from: "2026-11-29" });
    expect(parseRange("ever", "2026-12-09")).toBeNull();
  });

  it("finds one contact by full name or unique first name", () => {
    expect(findContact("did I meet Siddharth Sethi", contacts, {})?.id).toBe(2);
    expect(findContact("what did dev say", contacts, {})?.id).toBe(3);
    expect(findContact("what happened", contacts, {})).toBeNull();
  });

  it("answers how many times I met someone from the tables, no model", async () => {
    const db = fakeDb({
      meeting_participants: [{ meeting_id: 9 }, { meeting_id: 12 }, { meeting_id: 13 }],
      meetings: [
        { id: 13, title: "Sethi, week 2 Sunday call", started_at: "2026-12-06T10:00:00Z", duration_min: 113 },
        { id: 12, title: "Sethi, Nabz", started_at: "2026-12-02T10:00:00Z", duration_min: 48 },
        { id: 9, title: "Sethi, 2nd call", started_at: "2026-11-20T10:00:00Z", duration_min: 86 },
      ],
    });
    const r = await routeAsk({ db, question: "how many times have I met Siddharth Sethi this month", scope: {}, today: "2026-12-09", tz: "Asia/Kolkata", contacts });
    expect(r?.route).toBe("count_meetings");
    expect(r?.answer).toContain("You met Siddharth Sethi 2 times this month");
    expect(r?.answer).toContain("[m:13@0]");
    expect(r?.answer).not.toContain("[m:9@0]");
  });

  it("lists late promises from the tables and leaves open questions to the model", async () => {
    const db = fakeDb({
      tasks: [
        { id: 1, text: "You will send the proposal", due_date: "2026-12-01T00:00:00Z", status: "open", direction: "i_owe", meeting_id: 13, evidence_ts_sec: 2173 },
        { id: 2, text: "You will book the call", due_date: "2026-12-20T00:00:00Z", status: "open", direction: "i_owe", meeting_id: 13, evidence_ts_sec: 10 },
      ],
    });
    const late = await routeAsk({ db, question: "what are my overdue promises", scope: {}, today: "2026-12-09", tz: "Asia/Kolkata", contacts });
    expect(late?.route).toBe("late_promises");
    expect(late?.answer).toContain("8 days late");
    expect(late?.answer).toContain("[m:13@2173]");
    expect(late?.answer).not.toContain("book the call");
    const open = await routeAsk({ db, question: "what did Siddharth think about the website redesign?", scope: {}, today: "2026-12-09", tz: "Asia/Kolkata", contacts });
    expect(open).toBeNull();
  });
});

describe("pipeline linking (T11)", () => {
  const selfInfo = { sales_id: 1, names: ["Rahul", "Rahil", "Rahul Deshmukh"] };
  const selfRow = { id: 1, display_name: "Rahul Deshmukh", speaker_label: "Rahul", contact_id: null, sales_id: 1, role: "self" };

  it("maps every label that is the owner to the one self participant", () => {
    const res = resolveSpeakers(["Rahul", "Rahul Deshmukh", "You", "Rahil", "Hemant Kapadia"], [selfRow], selfInfo);
    const mine = [...res.values()].filter((r) => r.is_self);
    expect(mine.map((r) => r.label).sort()).toEqual(["Rahul", "Rahul Deshmukh", "Rahil", "You"]);
    expect(new Set(mine.map((r) => r.participant_id))).toEqual(new Set([1]));
    expect(res.get("Hemant Kapadia")).toMatchObject({ is_self: false, participant_id: null });
  });

  it("counts two labels of the owner as one talk row", () => {
    const segs = [
      { speaker: "Rahul", start_sec: 0, end_sec: 60, text: "hello" },
      { speaker: "Rahul", start_sec: 60, end_sec: 80, text: "hi" },
      { speaker: "Hemant", start_sec: 80, end_sec: 100, text: "yes" },
    ];
    const isSelf = (l: string) => l !== "Hemant";
    const talk = computeTalkStats(segs, isSelf, (l) => (isSelf(l) ? "Rahul" : l));
    expect(talk.map((t) => [t.speaker, t.pct])).toEqual([["Rahul", 80], ["Hemant", 20]]);
  });

  const companies = [{ id: 5, name: "Annapurna Bakers Pvt Ltd" }, { id: 6, name: "Dev Studios" }];
  it("links a company only through a participant or when it is the subject", () => {
    expect(linkCompany({ participantCompanyIds: [null, 6], extractedCompanyIds: [5], companies, title: "Call" })).toMatchObject({ company_id: 6, via: "participant" });
    expect(linkCompany({ participantCompanyIds: [], extractedCompanyIds: [5], companies, title: "Annapurna Bakers pricing call" })).toMatchObject({ company_id: 5, via: "subject" });
  });

  it("only proposes a company that is merely mentioned", () => {
    expect(linkCompany({ participantCompanyIds: [null], extractedCompanyIds: [5], companies, title: "Hemant Kapadia, content coaching" })).toEqual({
      company_id: null,
      via: null,
      candidate_id: 5,
    });
  });

  it("never links a deal from another company", () => {
    const deals = [
      { id: 1, company_id: 5, archived_at: null },
      { id: 2, company_id: 6, archived_at: null },
    ];
    expect(chooseDeal(2, 5, deals)).toBeNull();
    expect(chooseDeal(null, 5, deals)).toBe(1);
    expect(chooseDeal(2, 6, deals)).toBe(2);
    expect(chooseDeal(1, null, deals)).toBeNull();
  });

  it("spots generic titles", () => {
    expect(isGenericTitle("Meeting")).toBe(true);
    expect(isGenericTitle("Untitled")).toBe(true);
    expect(isGenericTitle("Meeting on Dec 8")).toBe(true);
    expect(isGenericTitle("Hemant Kapadia, content coaching")).toBe(false);
  });
});


describe("learned memory (T12)", () => {
  const rows: MemoryRow[] = [
    { kind: "self_alias", key: "Rahul Deshmukh", value: {} },
    { kind: "speaker_alias", key: "Speaker 2", value: { contact_id: 7, name: "Lalitha Iyer" } },
    { kind: "contact_alias", key: "Lalitha A", value: { contact_id: 7, name: "Lalitha Iyer" } },
    { kind: "company_alias", key: "Annapurna Bakers Pvt", value: { name: "Annapurna Bakers" } },
    { kind: "type_rule", key: "Weekly sync", value: { meeting_type: "internal" } },
    { kind: "note", key: "n1", value: { text: "The user rejected the CRM change Create deal X." } },
  ];
  const aliases = buildAliases(rows);
  const self = { sales_id: 1, names: ["Rahil"] };

  it("normalises keys", () => {
    expect(memKey("  Rahul Deshmukh ")).toBe("rahul deshmukh");
    expect(aliases.self).toEqual(["rahul deshmukh"]);
  });

  it("a taught self alias resolves to you without a model call", () => {
    const parts = [{ id: 1, display_name: "Rahil", speaker_label: null, contact_id: null, sales_id: 1, role: "self" }];
    const without = resolveSpeakers(["Rahul Deshmukh", "Dev"], parts, self);
    expect(without.get("Rahul Deshmukh")?.is_self).toBe(false);
    const withAlias = resolveSpeakers(["Rahul Deshmukh", "Dev"], parts, self, aliases);
    expect(withAlias.get("Rahul Deshmukh")).toMatchObject({ is_self: true, participant_id: 1, confidence: "high" });
  });

  it("a taught speaker label resolves to the linked contact and its participant row", () => {
    const parts = [
      { id: 1, display_name: "Rahul", speaker_label: null, contact_id: null, sales_id: 1, role: "self" },
      { id: 2, display_name: "Lalitha Iyer", speaker_label: null, contact_id: 7, sales_id: null, role: "attendee" },
    ];
    const r = resolveSpeakers(["Speaker 2", "Rahul"], parts, self, aliases).get("Speaker 2");
    expect(r).toMatchObject({ name: "Lalitha Iyer", contact_id: 7, participant_id: 2, is_self: false, confidence: "high" });
    // without a participant row the contact is still known
    const lone = resolveSpeakers(["Speaker 2"], [], self, aliases).get("Speaker 2");
    expect(lone).toMatchObject({ contact_id: 7, participant_id: null });
  });

  it("rewrites extracted names from contact and company aliases", () => {
    const ex = {
      people: [{ name: "Lalitha A", company: "Annapurna Bakers Pvt" }],
      relationships: [{ from: "Lalitha A", to: "Dev" }],
      companies: [{ name: "Annapurna Bakers Pvt" }],
      promises: [{ owner: { name: "Lalitha A" }, counterparty: null }],
    } as never;
    expect(applyAliasesToExtraction(ex, aliases)).toBe(5);
    const e = ex as { people: { name: string; company: string }[]; companies: { name: string }[] };
    expect(e.people[0]).toMatchObject({ name: "Lalitha Iyer", company: "Annapurna Bakers" });
    expect(e.companies[0].name).toBe("Annapurna Bakers");
  });

  it("type rules match by normalised title", () => {
    expect(typeRuleFor(rows, "weekly  SYNC")).toBe("internal");
    expect(typeRuleFor(rows, "Other call")).toBeNull();
  });

  it("known facts stay under the cap, newest first", () => {
    const many: MemoryRow[] = Array.from({ length: 400 }, (_, i) => ({
      kind: "note",
      key: `k${i}`,
      value: { text: `Fact number ${i} ${"x".repeat(100)}` },
      created_at: new Date(2026, 0, 1, 0, i).toISOString(),
    }));
    const block = knownFactsBlock(many);
    expect(block.length).toBeLessThanOrEqual(3200);
    expect(block.split("\n")[0]).toContain("Fact number 399");
    expect(knownFactsBlock([])).toBe("");
  });

  it("past context stays under the cap and never carries transcripts", () => {
    const block = pastContextBlock({
      meetings: [
        { title: "Call", date: "2026-12-01", one_liner: "Priced the pilot.", user_notes: "n".repeat(5000), people: ["Lalitha"] },
        { title: "Call 2", date: "2026-11-20", one_liner: "Intro.", user_notes: null, people: [] },
      ],
      promises: Array.from({ length: 8 }, (_, i) => ({ text: `promise ${i}`, due: "2026-12-12", who: "Lalitha" })),
      notes: [{ who: "Lalitha", text: "Prefers WhatsApp" }],
    });
    expect(block.length).toBeLessThanOrEqual(6000);
    expect(block).toContain("Priced the pilot.");
    expect(block).toContain("Open promises with them:");
  });
});
