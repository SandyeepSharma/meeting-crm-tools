import { describe, expect, it } from "vitest";
import { compactMeeting, personName, queryWords, todayIso, TRANSCRIPT_LIMIT } from "./format.ts";

describe("mcp format", () => {
  it("todayIso uses Asia/Kolkata and shifts by days", () => {
    const lateUtc = new Date("2026-12-10T20:00:00Z"); // 01:30 on 11 Dec in India
    expect(todayIso(0, lateUtc)).toBe("2026-12-11");
    expect(todayIso(7, lateUtc)).toBe("2026-12-18");
  });

  it("personName joins the parts that exist", () => {
    expect(personName({ first_name: "Nia", last_name: "Rao" })).toBe("Nia Rao");
    expect(personName({ first_name: "Nia", last_name: " " })).toBe("Nia");
    expect(personName({})).toBe("(no name)");
  });

  it("compactMeeting leaves the transcript out unless asked, and caps it", () => {
    const m = { id: 1, title: "T", summary_en: { one_liner: "x" }, transcript_text: "a".repeat(TRANSCRIPT_LIMIT + 5) };
    expect(compactMeeting(m, false).transcript).toBeUndefined();
    expect(compactMeeting(m, false).one_liner).toBe("x");
    const withT = compactMeeting(m, true).transcript as string;
    expect(withT.startsWith("a".repeat(TRANSCRIPT_LIMIT))).toBe(true);
    expect(withT).toContain("[cut at");
  });

  it("queryWords drops filler and unsafe characters", () => {
    expect(queryWords("My call with Lakshmi about the contract!")).toEqual(["lakshmi", "contract"]);
    expect(queryWords("harborline, (meeting)")).toEqual(["harborline"]);
    expect(queryWords(undefined)).toEqual([]);
  });
});
