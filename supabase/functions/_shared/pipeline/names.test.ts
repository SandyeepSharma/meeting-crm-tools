import { describe, expect, it } from "vitest";
import { resolveFirstNames, rosterBlock, type KnownPerson } from "./names.ts";
import { combinedPrompt, combinedSchema, COMBINED_SYSTEM, DEEP_BRIEF } from "../prompts/pipeline.ts";
import type { Extraction } from "./types.ts";

// Two Zubins on a call: Zubin Rastogi is on Rahul's team, Zubin Tiwari works at the client.
const TRANSCRIPT = [
  "[00:00:04] Rahul (you): Thanks for joining. Zubin, can you share the brand kit?",
  "[00:00:09] Zubin Tiwari: Yes, I will send the brand kit by Friday.",
  "[00:00:20] Rahul (you): And Zubin will set up the shoot schedule on our side.",
  "[00:00:26] Zubin Rastogi: I will block the studio for Monday.",
].join("\n");

const known: KnownPerson[] = [
  { name: "Zubin Rastogi", side: "team" },
  { name: "Zubin Tiwari", side: "other", company: "Annapurna Bakers Foods" },
  { name: "Priya Rao", side: "other", company: "Annapurna Bakers Foods" },
];

const blank = (): Extraction =>
  ({
    meeting_type: "client-call",
    language: "en",
    one_liner: "",
    topics: [],
    promises: [],
    decisions: [],
    people: [],
    relationships: [],
    companies: [],
    deal: null,
    price_mentions: [],
    upsell: [],
    events: [],
    follow_up: null,
    status_signal: null,
    constraints: [],
  }) as Extraction;

const promise = (name: string, kind: "team" | "participant" | "third_party" | "self", counterparty: string | null = null) => ({
  text: `${name} will do it`,
  owner: { kind, name },
  counterparty,
  due: { date: null, source: "none" as const, phrase: null },
  priority: 2,
  type: "none",
  evidence_quote: "x",
  ts_sec: 9,
  confidence: 0.9,
});

describe("two people with the same first name (T22)", () => {
  it("puts both Zubins, their sides and the rule in the prompt", () => {
    const roster = rosterBlock(known);
    expect(roster).toContain("Zubin Rastogi");
    expect(roster).toContain("Zubin Tiwari (Annapurna Bakers Foods)");
    expect(roster).toContain("Same first name on more than one person: zubin");
    const prompt = combinedPrompt({
      title: "Brand kit and shoot",
      meetingType: "client-call",
      meetingDateLocal: "2026-12-10",
      timezone: "Asia/Kolkata",
      durationMin: 30,
      speakers: ["Rahul (you)", "Zubin Tiwari", "Zubin Rastogi"],
      crmContext: roster,
      wisprSummary: null,
      rubric: [],
      talkFacts: "",
      recapFacts: "",
      transcript: TRANSCRIPT,
    });
    expect(prompt).toContain("The user's team (sales users):\n- Zubin Rastogi");
    expect(COMBINED_SYSTEM).toContain("name_flags");
    expect(COMBINED_SYSTEM).toContain("full name");
    const props = (combinedSchema({ dealStages: ["lead"], rubricKeys: [] }) as { properties: Record<string, unknown> }).properties;
    expect(props.name_flags).toBeTruthy();
  });

  it("resolves a bare Zubin by the side the model gave", () => {
    const ex = blank();
    ex.promises = [promise("Zubin", "team"), promise("Zubin", "participant", "Rahul")];
    ex.people = [{ name: "Zubin", role: null, company: "Annapurna Bakers Foods", present: true, email: null, city: null }];
    const flags = resolveFirstNames(ex, known, ["Rahul"]);
    expect(ex.promises[0].owner.name).toBe("Zubin Rastogi");
    expect(ex.promises[1].owner.name).toBe("Zubin Tiwari");
    expect(ex.people[0].name).toBe("Zubin Tiwari");
    expect(flags).toEqual([]);
  });

  it("flags instead of guessing when both fit", () => {
    const ex = blank();
    ex.relationships = [{ from: "Zubin", to: "Priya Rao", kind: "works_with", evidence_quote: "x" }];
    const flags = resolveFirstNames(ex, known, ["Rahul"]);
    expect(ex.relationships[0].from).toBe("Zubin");
    expect(flags).toHaveLength(1);
    expect(flags[0].candidates.sort()).toEqual(["Zubin Rastogi", "Zubin Tiwari"]);
  });

  it("leaves full names, the user and unknown first names alone", () => {
    const ex = blank();
    ex.promises = [promise("Zubin Tiwari", "participant"), promise("Rahul", "self"), promise("Dev", "third_party")];
    expect(resolveFirstNames(ex, known, ["Rahul Deshmukh", "Rahul"])).toEqual([]);
    expect(ex.promises.map((p) => p.owner.name)).toEqual(["Zubin Tiwari", "Rahul", "Dev"]);
  });

  it("does not turn a teammate's first name into the client when only the client is known", () => {
    const ex = blank();
    ex.promises = [promise("Zubin", "team")];
    resolveFirstNames(ex, [{ name: "Zubin Tiwari", side: "other" }], ["Rahul"]);
    expect(ex.promises[0].owner.name).toBe("Zubin");
  });
});

describe("deeper analysis brief (T22)", () => {
  it("asks for more topics, every promise and every number, and is only added on request", () => {
    expect(DEEP_BRIEF).toContain("8 to 20 topics");
    expect(DEEP_BRIEF).toContain("every commitment");
    const base = { title: "t", meetingType: "x", meetingDateLocal: "d", timezone: "tz", durationMin: 1, speakers: [], crmContext: "", wisprSummary: null, rubric: [], talkFacts: "", recapFacts: "", transcript: "T" };
    expect(combinedPrompt(base)).not.toContain("DEEPER ANALYSIS");
    expect(combinedPrompt({ ...base, deep: true })).toContain("DEEPER ANALYSIS");
  });
});
