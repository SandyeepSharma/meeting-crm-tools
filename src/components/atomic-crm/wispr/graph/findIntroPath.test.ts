import { describe, expect, it } from "vitest";
import { findIntroPath, type IntroEdge } from "./findIntroPath";
import { buildGraph } from "./graphModel";

// The real local graph: you met Sethi often, Sethi knows Nandini, Gaurav introduced Nandini.
const real: IntroEdge[] = [
  { source: "you", target: "sethi", strength: 0.9, kind: "met_with" },
  { source: "sethi", target: "nandini", strength: 0.5, kind: "knows" },
  { source: "gaurav", target: "nandini", strength: 0.5, kind: "introduced" },
  { source: "sethi", target: "pallavi", strength: 0.5, kind: "knows" },
  { source: "you", target: "farhan", strength: 0.5, kind: "met_with" },
  { source: "farhan", target: "sahayak desk", strength: 0.5, kind: "knows" },
];

describe("findIntroPath", () => {
  it("finds You > Sethi > Nandini Reddy", () => {
    const p = findIntroPath(real, "you", "nandini");
    expect(p?.nodes).toEqual(["you", "sethi", "nandini"]);
    expect(p?.hops.map((h) => h.strength)).toEqual([0.9, 0.5]);
    expect(p?.warmth).toBeCloseTo(0.45);
  });

  it("travels edges in either direction", () => {
    const p = findIntroPath(real, "you", "gaurav");
    expect(p?.nodes).toEqual(["you", "sethi", "nandini", "gaurav"]);
  });

  it("prefers two strong hops over one weak direct tie", () => {
    const edges: IntroEdge[] = [
      { source: "you", target: "t", strength: 0.2 },
      { source: "you", target: "a", strength: 0.9 },
      { source: "a", target: "t", strength: 0.9 },
    ];
    expect(findIntroPath(edges, "you", "t")?.nodes).toEqual(["you", "a", "t"]);
  });

  it("prefers the direct tie when it is strong enough", () => {
    const edges: IntroEdge[] = [
      { source: "you", target: "t", strength: 0.7 },
      { source: "you", target: "a", strength: 0.8 },
      { source: "a", target: "t", strength: 0.8 },
    ];
    expect(findIntroPath(edges, "you", "t")?.nodes).toEqual(["you", "t"]);
  });

  it("keeps the strongest of parallel edges", () => {
    const edges: IntroEdge[] = [
      { source: "you", target: "t", strength: 0.3, kind: "mentioned" },
      { source: "t", target: "you", strength: 0.8, kind: "met_with" },
    ];
    const p = findIntroPath(edges, "you", "t");
    expect(p?.hops[0]).toMatchObject({ strength: 0.8, kind: "met_with" });
  });

  it("returns null when there is no path", () => {
    expect(
      findIntroPath([...real, { source: "x", target: "y", strength: 1 }], "you", "y"),
    ).toBeNull();
    expect(findIntroPath(real, "you", "nobody")).toBeNull();
  });

  it("returns a zero-hop path to yourself", () => {
    expect(findIntroPath(real, "you", "you")).toEqual({
      nodes: ["you"],
      hops: [],
      warmth: 1,
    });
  });
});


describe("buildGraph", () => {
  const contacts = [
    { id: 1, first_name: "Siddharth", last_name: "Sethi", nb_meetings: 4, status: "hot" },
    { id: 2, first_name: "Nandini", last_name: "Reddy", nb_meetings: 0, status: "hot" },
    { id: 3, first_name: "Gaurav", last_name: "", nb_meetings: 0, status: "cold" },
  ];
  const rel = (id: number, from: number | null, to: number, kind: "met_with" | "introduced", strength = 0.5, meeting: number | null = null) => ({
    id, from_contact_id: from, to_contact_id: to, kind, strength, evidence_quote: null, source_meeting_id: meeting, created_at: "2026-12-01T00:00:00Z",
  });
  const meetings = [
    { id: 10, started_at: "2026-12-02T10:00:00Z", is_private: false },
    { id: 11, started_at: "2026-12-03T10:00:00Z", is_private: true },
  ];

  it("merges duplicate ties and folds shared calls into explicit edges", () => {
    const g = buildGraph(
      contacts,
      [rel(1, null, 1, "met_with", 0.9), rel(2, null, 1, "met_with", 0.6, 10), rel(3, 3, 2, "introduced")],
      [{ meeting_id: 10, contact_id: 1 }],
      meetings,
    );
    const youHusain = g.links.filter((l) => l.target === "c1");
    expect(youHusain).toHaveLength(1);
    expect(youHusain[0]).toMatchObject({ strength: 0.9, meetingId: 10, count: 1 });
    expect(g.links.find((l) => l.kind === "introduced")).toMatchObject({ source: "c3", target: "c2", directed: true });
  });

  it("never uses private meetings", () => {
    const g = buildGraph(contacts, [], [{ meeting_id: 11, contact_id: 2 }], meetings);
    expect(g.links).toHaveLength(0);
  });
});
