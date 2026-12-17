import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATE, fillTemplate, taskBullet } from "./notesEmail.ts";

describe("notes email body", () => {
  it("lists both sides as bullets and points to the PDF", () => {
    const out = fillTemplate(DEFAULT_TEMPLATE, "Hemant", [
      { text: "Hemant will record a testimonial", direction: "they_owe", status: "open", due_date: "2026-12-12T18:00:00+05:30" },
      { text: "You will send the proposal", direction: "i_owe", status: "open" },
      { text: "Dropped thing", direction: "i_owe", status: "dropped" },
    ]);
    expect(out).toContain("Hi Hemant,");
    expect(out).toContain("What you'll do:\n- Record a testimonial (by 12 Dec)");
    expect(out).toContain("What I'll do:\n- Send the proposal");
    expect(out).not.toContain("Dropped");
    expect(out).toContain("The full notes are in the attached PDF.");
    expect(out).not.toContain("—");
  });
  it("says so when a side has nothing", () => {
    expect(fillTemplate("{their_tasks}|{my_tasks}", "A", [])).toBe("- Nothing specific for now.|- Nothing new for now.");
  });
  it("keeps text without an owner prefix", () => {
    expect(taskBullet({ text: "Brochures by Monday", direction: "they_owe" })).toBe("- Brochures by Monday");
  });
});
