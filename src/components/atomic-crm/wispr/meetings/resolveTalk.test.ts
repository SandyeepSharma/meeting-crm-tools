import { describe, expect, it } from "vitest";

import type { MeetingParticipant } from "../types";
import { resolveTalk } from "./meetingUtils";

const p = (o: Partial<MeetingParticipant>) =>
  ({ id: 1, meeting_id: 1, display_name: "X", role: "attendee", ...o }) as MeetingParticipant;

const row = (speaker: string, pct: number, o = {}) => ({
  speaker,
  pct,
  is_self: false,
  sales_id: null,
  contact_id: null,
  questions: 1,
  filler_per_min: 0,
  longest_monologue_sec: 10,
  ...o,
});

describe("resolveTalk", () => {
  it("collapses unmatched Speaker N rows into one row when others resolved", () => {
    const out = resolveTalk(
      [row("Rahul", 56, { is_self: true }), row("Nia", 38, { contact_id: 29 }), row("Speaker 2", 3), row("Speaker 5", 2)],
      [p({ id: 1, role: "self", display_name: "Rahul Deshmukh" }), p({ id: 2, contact_id: 29, display_name: "Nia" })],
    );
    expect(out.map((r) => r.name)).toEqual(["You", "Nia", "Other voices"]);
    expect(out[2].pct).toBe(5);
  });

  it("matches a lone unknown voice to the lone unmatched attendee", () => {
    const out = resolveTalk(
      [row("Rahul", 46, { is_self: true }), row("Speaker 2", 54)],
      [p({ id: 1, role: "self", display_name: "Rahul Deshmukh" }), p({ id: 2, display_name: "Pooja" })],
    );
    expect(out.map((r) => r.name)).toEqual(["You", "Pooja"]);
  });

  it("keeps raw labels when nothing could be resolved", () => {
    const out = resolveTalk([row("Speaker 1", 50), row("Speaker 2", 50)], []);
    expect(out.map((r) => r.name)).toEqual(["Speaker 1", "Speaker 2"]);
  });
});
