import { describe, expect, it } from "vitest";

import type { Contact, Deal, PromiseRow } from "../../types";
import type { MeetingListItem, Scorecard } from "../types";
import { buildWeeklyDigest, digestToText, mondayOf } from "./buildWeeklyDigest";

// Week of Monday 1 Dec 2026.
const WEEK = "2026-12-01";
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();

const meeting = (p: Partial<MeetingListItem>) =>
  ({ id: 1, title: "Call", started_at: at(2), duration_min: 30, score: 70, ...p }) as MeetingListItem;

describe("buildWeeklyDigest", () => {
  it("finds the Monday of a week", () => {
    expect(mondayOf(new Date(2026, 11, 6))).toBe("2026-11-30");
    expect(mondayOf("2026-12-08T10:00:00")).toBe("2026-12-07");
  });

  it("counts calls and hours only inside the week", () => {
    const d = buildWeeklyDigest({
      weekStart: WEEK,
      meetings: [
        meeting({ id: 1, duration_min: 60 }),
        meeting({ id: 2, started_at: at(5), duration_min: 30 }),
        meeting({ id: 3, started_at: at(10) }),
      ],
      tasks: [],
    });
    expect(d.calls).toBe(2);
    expect(d.hours).toBe(1.5);
  });

  it("ranks top 3 and picks the weakest call with a coaching tip", () => {
    const scorecards = [{ meeting_id: 4, coaching: ["Ask about budget earlier"] }] as Scorecard[];
    const d = buildWeeklyDigest({
      weekStart: WEEK,
      meetings: [
        meeting({ id: 1, score: 90 }),
        meeting({ id: 2, score: 80 }),
        meeting({ id: 3, score: 70 }),
        meeting({ id: 4, score: 40, title: "Rough one" }),
      ],
      tasks: [],
      scorecards,
    });
    expect(d.top_calls.map((c) => c.meeting_id)).toEqual([1, 2, 3]);
    expect(d.weakest_call).toMatchObject({ meeting_id: 4, tip: "Ask about budget earlier" });
  });

  it("counts promises made, kept and late", () => {
    const task = (p: Partial<PromiseRow>) =>
      ({ id: 1, direction: "i_owe", status: "open", created_at: at(20), due_date: null, ...p }) as PromiseRow;
    const d = buildWeeklyDigest({
      weekStart: WEEK,
      meetings: [],
      tasks: [
        task({ id: 1, created_at: at(2) }),
        task({ id: 2, created_at: at(3), status: "done", done_date: at(4) }),
        task({ id: 3, created_at: at(1, 9), due_date: at(3) }),
        task({ id: 4, direction: "they_owe", created_at: at(2) }),
      ],
    });
    expect(d.promises).toEqual({ made: 3, kept: 1, late: 1 });
  });

  it("lists deals moved, new people, cold contacts and next week prep", () => {
    const d = buildWeeklyDigest({
      weekStart: WEEK,
      meetings: [meeting({ id: 9, title: "Next", started_at: at(9) }), meeting({ id: 10, title: "Prepped", started_at: at(10) })],
      tasks: [],
      deals: [{ id: 5, name: "Acme", stage: "proposal", stage_entered_at: at(3) }] as Deal[],
      contacts: [
        { id: 1, first_name: "Asha", last_name: "Rao", first_seen: at(2), last_seen: at(2), status: "warm" },
        { id: 2, first_name: "Old", last_name: "Friend", first_seen: "2026-01-01", last_seen: "2026-10-01", status: "cold" },
      ] as unknown as Contact[],
      dossiers: [{ meeting_id: 10 }] as never[],
    });
    expect(d.deals_moved).toEqual([{ deal_id: 5, name: "Acme", stage: "proposal" }]);
    expect(d.new_people.map((p) => p.name)).toEqual(["Asha Rao"]);
    expect(d.went_cold.map((p) => p.name)).toEqual(["Old Friend"]);
    expect(d.next_week.map((m) => [m.meeting_id, m.prep_ready])).toEqual([[9, false], [10, true]]);
    expect(digestToText(d)).toContain("Acme to proposal");
  });
});
