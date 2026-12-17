import { describe, expect, it } from "vitest";
import { cleanCalendarAttendees, planVoices, realOthers } from "./attendees.ts";
import { resolveSpeakers, type ParticipantRow } from "./speakers.ts";
import { parseTranscript } from "./transcript.ts";

const SELF = { sales_id: 1, names: ["Rahul", "Rahul", "Rahul Deshmukh"] };
const me: ParticipantRow = { id: 1, display_name: "Rahul Deshmukh", speaker_label: "Rahul", contact_id: null, sales_id: 1, role: "self" };
const meera: ParticipantRow = { id: 2, display_name: "Dr. Meera Kulkarni", speaker_label: null, contact_id: 24, sales_id: null, role: "attendee" };
const bob: ParticipantRow = { id: 3, display_name: "Bob Rao", speaker_label: null, contact_id: 25, sales_id: null, role: "attendee" };

// A 2-person call that Wispr split into 4 voices.
const TRANSCRIPT = [
  "Rahul:  Hi doctor, tell me about the hospital workflow.",
  "Speaker 1:  We have three wards and the admission desk is slow.",
  "Speaker 2:  Yes, the discharge paperwork takes hours.",
  "Rahul:  And the school side?",
  "Speaker 3:  Same story, attendance is on paper.",
  "Speaker 1:  We would like a single dashboard.",
].join("\n");

const PCT = new Map([["Rahul", 40], ["Speaker 1", 30], ["Speaker 2", 20], ["Speaker 3", 10]]);

const run = (participants: ParticipantRow[]) => {
  const segs = parseTranscript(TRANSCRIPT, null);
  const res = resolveSpeakers(segs.map((s) => s.speaker), participants, SELF);
  return { res, plan: planVoices([...res.values()], PCT, participants, 1) };
};

describe("planVoices", () => {
  it("merges every extra voice of a 2-person call into the one real attendee", () => {
    const { plan } = run([me, meera]);
    expect(plan.expected).toBe(2);
    expect(plan.voices).toBe(4);
    expect(plan.exceeds).toBe(true);
    expect([...plan.merges.entries()].sort()).toEqual([["Speaker 1", 2], ["Speaker 2", 2], ["Speaker 3", 2]]);
    expect(plan.unmapped).toEqual([]);
  });

  it("never creates a participant when several attendees are free and nothing says who is who", () => {
    const { plan } = run([me, meera, bob]);
    expect(plan.merges.size).toBe(0);
    expect(plan.unmapped.sort()).toEqual(["Speaker 1", "Speaker 2", "Speaker 3"]);
    expect(plan.exceeds).toBe(true);
  });

  it("uses the name the speaker check gave a voice", () => {
    const { res } = run([me, meera, bob]);
    res.get("Speaker 1")!.name = "Bob Rao";
    res.get("Speaker 2")!.name = "Meera";
    const plan = planVoices([...res.values()], PCT, [me, meera, bob], 1);
    expect(plan.merges.get("Speaker 1")).toBe(3);
    expect(plan.merges.get("Speaker 2")).toBe(2);
    expect(plan.unmapped).toEqual(["Speaker 3"]);
  });

  it("gives the last free attendee the leftover generic voice", () => {
    const { res } = run([me, meera, bob]);
    res.get("Speaker 1")!.name = "Bob Rao";
    const plan = planVoices([...res.values()], PCT, [me, meera, bob], 1);
    expect(plan.merges.get("Speaker 2")).toBe(2);
    expect(plan.merges.get("Speaker 3")).toBe(2);
  });

  it("does not guess when none of the voices is clearly the user", () => {
    const res = resolveSpeakers(["Speaker 1", "Speaker 2"], [me, meera], SELF);
    const plan = planVoices([...res.values()], new Map(), [me, meera], 1);
    expect(plan.merges.size).toBe(0);
    expect(plan.unmapped.sort()).toEqual(["Speaker 1", "Speaker 2"]);
  });

  it("does not flag a call whose voices match the people", () => {
    const res = resolveSpeakers(["Rahul", "Dr. Meera Kulkarni"], [me, meera], SELF);
    const plan = planVoices([...res.values()], new Map(), [me, meera], 1);
    expect(plan.exceeds).toBe(false);
    expect(plan.merges.size).toBe(0);
  });

  it("ignores invented Speaker N rows and mentioned people when counting attendees", () => {
    const ghost: ParticipantRow = { id: 9, display_name: "Speaker 2", speaker_label: "Speaker 2", contact_id: null, sales_id: null, role: "speaker_only" };
    const named: ParticipantRow = { id: 10, display_name: "Raj", speaker_label: null, contact_id: null, sales_id: null, role: "mentioned" };
    expect(realOthers([me, meera, ghost, named], 1).map((p) => p.id)).toEqual([2]);
  });
});

describe("cleanCalendarAttendees", () => {
  it("collapses the user's copies into one and drops generic names", () => {
    const out = cleanCalendarAttendees(
      [
        { name: "Rahul Deshmukh", organizer: true },
        { name: "Rahul Deshmukh" },
        { name: "Tanvi", email: "s@x.com" },
        { name: "Speaker 2" },
        { name: "" },
        { name: "Tanvi", email: "s@x.com" },
      ],
      ["Rahul", "Rahul", "Rahul Deshmukh"],
      "Rahul Deshmukh",
    );
    expect(out).toEqual([{ name: "Rahul Deshmukh", email: null }, { name: "Tanvi", email: "s@x.com" }]);
  });
});
