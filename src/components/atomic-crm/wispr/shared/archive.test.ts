import { describe, expect, it } from "vitest";

import { applyArchiveFilter, isOpenDealStage, isPersonArchived, metInLabel, type CallLink } from "./archive";

const call = (id: number, title: string, started_at: string, kind: "met" | "mentioned" = "met", archived = false): CallLink => ({
  id,
  title,
  started_at,
  kind,
  archived,
});

describe("isPersonArchived", () => {
  it("hides a person when every call is archived and there is no open deal", () => {
    expect(isPersonArchived({ calls: [{ archived: true }, { archived: true }], hasOpenDeal: false })).toBe(true);
  });
  it("keeps a person with one live call, an open deal, or no calls at all", () => {
    expect(isPersonArchived({ calls: [{ archived: true }, { archived: false }], hasOpenDeal: false })).toBe(false);
    expect(isPersonArchived({ calls: [{ archived: true }], hasOpenDeal: true })).toBe(false);
    expect(isPersonArchived({ calls: [], hasOpenDeal: false })).toBe(false);
  });
  it("a manual archive wins", () => {
    expect(isPersonArchived({ archivedAt: "2026-12-10", calls: [{ archived: false }], hasOpenDeal: true })).toBe(true);
  });
  it("treats won and lost deals as closed", () => {
    expect(isOpenDealStage("negotiating")).toBe(true);
    expect(isOpenDealStage("on-hold")).toBe(true);
    expect(isOpenDealStage("won")).toBe(false);
  });
});

describe("applyArchiveFilter", () => {
  it("hides archived by default on people and meetings only", () => {
    expect(applyArchiveFilter("contacts", { status: "hot" })).toEqual({ status: "hot", is_archived: false });
    expect(applyArchiveFilter("meetings", {})).toEqual({ is_archived: false });
    expect(applyArchiveFilter("tasks", { a: 1 })).toEqual({ a: 1 });
  });
  it("shows only archived on request and leaves id lookups alone", () => {
    expect(applyArchiveFilter("contacts", { archived: true, status: "hot" })).toEqual({ status: "hot", is_archived: true });
    expect(applyArchiveFilter("contacts", { "id@in": "(1,2)" })).toEqual({ "id@in": "(1,2)" });
  });
});

describe("metInLabel", () => {
  it("names the most recent call they were on and counts the rest", () => {
    const label = metInLabel([
      call(1, "Old call", "2026-11-01T10:00:00Z"),
      call(7, "Rangoli Design Studio feedback calls", "2026-11-28T12:00:00Z"),
      call(3, "Middle", "2026-11-10T10:00:00Z"),
    ]);
    expect(label).toEqual({ text: "Met in Rangoli Design Studio feedback calls, 28 Nov", more: 2 });
  });
  it("says Mentioned in for people only talked about", () => {
    expect(metInLabel([call(4, "Sethi, 2nd call", "2026-11-29T10:00:00Z", "mentioned")])).toEqual({
      text: "Mentioned in Sethi, 2nd call, 29 Nov",
      more: 0,
    });
  });
  it("prefers a call they were on over a newer mention, and live calls over archived ones", () => {
    const label = metInLabel([
      call(1, "Newer mention", "2026-12-01T10:00:00Z", "mentioned"),
      call(2, "Real call", "2026-11-01T10:00:00Z"),
      call(3, "Archived call", "2026-12-05T10:00:00Z", "met", true),
    ]);
    expect(label?.text).toBe("Met in Real call, 1 Nov");
    expect(metInLabel([call(3, "Only archived", "2026-12-05T10:00:00Z", "met", true)])?.text).toBe("Met in Only archived, 5 Dec");
  });
  it("returns null with no calls", () => {
    expect(metInLabel([])).toBeNull();
    expect(metInLabel(undefined)).toBeNull();
  });
});
