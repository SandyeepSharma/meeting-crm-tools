import { describe, expect, it } from "vitest";

import { shouldAutoOpenTour } from "./tourState";

const base = { setupDone: false, dismissed: false, hasDemoData: false, meetingCount: null as number | null };

describe("shouldAutoOpenTour", () => {
  it("opens for a fresh install with demo data", () => {
    expect(shouldAutoOpenTour({ ...base, hasDemoData: true, meetingCount: 19 })).toBe(true);
  });
  it("opens when there are no meetings yet", () => {
    expect(shouldAutoOpenTour({ ...base, meetingCount: 0 })).toBe(true);
  });
  it("stays closed on an install with real meetings and no demo data", () => {
    expect(shouldAutoOpenTour({ ...base, meetingCount: 120 })).toBe(false);
  });
  it("stays closed while the meeting count is unknown", () => {
    expect(shouldAutoOpenTour(base)).toBe(false);
  });
  it("stays closed once setup is done", () => {
    expect(shouldAutoOpenTour({ ...base, setupDone: true, hasDemoData: true, meetingCount: 0 })).toBe(false);
  });
  it("stays closed once the tour was dismissed", () => {
    expect(shouldAutoOpenTour({ ...base, dismissed: true, hasDemoData: true, meetingCount: 0 })).toBe(false);
  });
});
