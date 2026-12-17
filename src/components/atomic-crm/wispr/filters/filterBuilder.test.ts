import { describe, expect, it } from "vitest";

import {
  bodyIsEmpty,
  bodyToFilter,
  conditionsToQuery,
  contactFields,
  describeCondition,
  isComplete,
  meetingFields,
  sameFilter,
} from "./filterBuilder";

const today = new Date(2026, 11, 10);

describe("conditionsToQuery", () => {
  it("builds equality, not-equal and array filters", () => {
    expect(
      conditionsToQuery(contactFields, [
        { field: "status", op: "is", value: "hot" },
        { field: "importance", op: "is_not", value: "low" },
        { field: "met_in_call", op: "is", value: "7" },
        { field: "call_folder", op: "is", value: "15" },
      ]),
    ).toEqual({
      status: "hot",
      "importance@neq": "low",
      "met_meeting_ids@cs": "{7}",
      "met_folder_ids@cs": "{15}",
    });
  });

  it("builds date and relative day filters", () => {
    expect(
      conditionsToQuery(
        contactFields,
        [
          { field: "next_follow_up", op: "before", value: "2026-12-25" },
          { field: "last_seen", op: "older_than_days", value: "30" },
        ],
        today,
      ),
    ).toEqual({ "next_follow_up@lt": "2026-12-25", "last_seen@lt": "2026-11-10" });
    expect(conditionsToQuery(contactFields, [{ field: "last_seen", op: "within_days", value: "7" }], today)).toEqual({
      "last_seen@gte": "2026-12-03",
    });
  });

  it("handles is set and is not set without a value", () => {
    expect(conditionsToQuery(contactFields, [{ field: "next_follow_up", op: "set" }])).toEqual({
      "next_follow_up@gte": "1900-01-01",
    });
    expect(conditionsToQuery(contactFields, [{ field: "next_follow_up", op: "not_set" }])).toEqual({
      "next_follow_up@is": null,
    });
  });

  it("skips incomplete or unknown conditions and merges array values (AND)", () => {
    expect(
      conditionsToQuery(contactFields, [
        { field: "status", op: "is", value: "" },
        { field: "nope", op: "is", value: "x" },
        { field: "tags", op: "is", value: "1" },
        { field: "tags", op: "is", value: "2" },
      ]),
    ).toEqual({ "tags@cs": "{1,2}" });
  });

  it("works for meetings", () => {
    expect(
      conditionsToQuery(meetingFields, [
        { field: "folder", op: "is", value: "9" },
        { field: "score", op: "gte", value: "70" },
        { field: "owner", op: "is", value: "1" },
      ]),
    ).toEqual({ "folder_ids@cs": "{9}", "score@gte": 70, owner_sales_id: "1" });
  });
});

describe("saved filter bodies", () => {
  it("combines saved list state with conditions and recognises it again", () => {
    const body = { values: { source: "met", status: "cold" }, conditions: [{ field: "importance", op: "is" as const, value: "urgent" }] };
    const filter = bodyToFilter(contactFields, body, today);
    expect(filter).toEqual({ source: "met", status: "cold", importance: "urgent" });
    expect(sameFilter(filter, { importance: "urgent", status: "cold", source: "met", q: "ab" })).toBe(true);
    expect(sameFilter(filter, { source: "met" })).toBe(false);
  });

  it("knows when there is nothing to save", () => {
    expect(bodyIsEmpty({ values: { q: "x" }, conditions: [] })).toBe(true);
    expect(bodyIsEmpty({ values: { status: "hot" } })).toBe(false);
    expect(bodyIsEmpty({ conditions: [{ field: "status", op: "is", value: "hot" }] })).toBe(false);
  });

  it("describes conditions in words", () => {
    expect(describeCondition(contactFields, { field: "status", op: "is", value: "hot" }, (_f, v) => v.toUpperCase())).toBe("Status is HOT");
    expect(describeCondition(contactFields, { field: "next_follow_up", op: "not_set" })).toBe("Next follow-up is not set");
    expect(isComplete({ field: "status", op: "is", value: " " })).toBe(false);
  });
});
