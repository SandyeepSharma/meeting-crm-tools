import { describe, expect, it } from "vitest";

import { activeTab, isGroupOpen, SECTIONS, sectionsFor } from "./sections";

describe("isGroupOpen", () => {
  it("opens the active section by default", () => {
    expect(isGroupOpen({}, "crm", true)).toBe(true);
    expect(isGroupOpen({}, "crm", false)).toBe(false);
  });
  it("an explicit choice wins", () => {
    expect(isGroupOpen({ crm: false }, "crm", true)).toBe(false);
    expect(isGroupOpen({ crm: true }, "crm", false)).toBe(true);
  });
});

describe("sidebar sub-items", () => {
  it("renames My calls to Scorecard and keeps the route", () => {
    const review = SECTIONS.find((s) => s.key === "review")!;
    const t = review.tabs.find((x) => x.label === "Scorecard");
    expect(t?.to).toBe("/scorecards");
    expect(activeTab(review, "/scorecards")?.label).toBe("Scorecard");
  });
  it("shows Private only in solo mode", () => {
    const labels = (m: "solo" | "team") =>
      sectionsFor(m).find((s) => s.key === "meetings")!.tabs.map((t) => t.label);
    expect(labels("solo")).toContain("Private");
    expect(labels("team")).not.toContain("Private");
  });
});
