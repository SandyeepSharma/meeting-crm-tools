import { describe, expect, it } from "vitest";

import { clearFollowUp, followUpDecision, setFollowUp } from "./followUp";

describe("followUpDecision", () => {
  const today = "2026-12-10";
  it("sets when nothing is planned, the old one passed, or the new date is sooner", () => {
    expect(followUpDecision(null, "2026-12-20", today)).toBe("set");
    expect(followUpDecision("2026-12-09", "2026-12-20", today)).toBe("set");
    expect(followUpDecision("2026-12-24", "2026-12-15", today)).toBe("set");
    expect(followUpDecision("2026-12-24", "2026-12-24", today)).toBe("set");
  });
  it("asks before pushing a sooner follow-up later", () => {
    expect(followUpDecision("2026-12-15", "2026-12-24", today)).toBe("confirm");
  });
});

describe("follow-up fields", () => {
  it("sets date, trimmed note and call together", () => {
    expect(setFollowUp("2026-12-24", "  share content ", 5)).toEqual({
      next_follow_up: "2026-12-24",
      next_follow_up_note: "share content",
      next_follow_up_meeting_id: 5,
    });
    expect(setFollowUp("2026-12-24", "   ").next_follow_up_note).toBeNull();
  });
  it("clears all three", () => {
    expect(clearFollowUp()).toEqual({ next_follow_up: null, next_follow_up_note: null, next_follow_up_meeting_id: null });
  });
});
