import { describe, expect, it } from "vitest";
import { describeFilters } from "./describeFilters";

const lookup = [
  { field: "status", value: "hot", label: "Hot" },
  { field: "relationship_type", value: "client", label: "Client" },
];

describe("describeFilters", () => {
  it("names quick filters with their label", () => {
    expect(describeFilters({ status: "hot" }, lookup)).toEqual([{ field: "status", keys: ["status"], text: "Status: Hot" }]);
    expect(describeFilters({ relationship_type: "client" }, lookup)[0].text).toBe("Relationship: Client");
  });
  it("groups range filters on one field into one pill and removes both keys", () => {
    const [p] = describeFilters({ "next_follow_up@gte": "2026-12-10", "next_follow_up@lte": "2026-12-14" }, lookup);
    expect(p.keys).toHaveLength(2);
    expect(p.text).toBe("Follow-up: from 2026-12-10, until 2026-12-14");
  });
  it("ignores search, source tab and empty values", () => {
    expect(describeFilters({ q: "nik", source: "met", status: undefined, tags: "" }, lookup)).toEqual([]);
  });
  it("shows tag array values", () => {
    expect(describeFilters({ "tags@cs": "{3}" }, lookup)[0].text).toBe("Tag: 3");
  });
});

describe("describeFilters archive and call filters", () => {
  it("shows the archived toggle as one pill", () => {
    expect(describeFilters({ archived: true }, [])).toEqual([{ field: "archived", keys: ["archived"], text: "Archived: only" }]);
  });
  it("names the call a person was met in", () => {
    expect(describeFilters({ "met_meeting_ids@cs": "{7}" }, [{ field: "met_meeting_ids", value: 7, label: "Rangoli Design Studio feedback calls" }])[0].text).toBe(
      "Met in call: Rangoli Design Studio feedback calls",
    );
  });
});
