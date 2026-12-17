import { describe, expect, it } from "vitest";
import { buildMindmap, clip } from "./buildMindmap";

const input = {
  title: "Annapurna Bakers (Lalitha Iyer)",
  client: "Annapurna Bakers",
  participants: [
    { name: "Rahul Deshmukh", role: "self" },
    { name: "Lalitha Iyer", role: "attendee" },
    { name: "Someone named", role: "mentioned" },
  ],
  decisions: ["Two interfaces in 3 to 4 months", "two interfaces in 3 to 4 months"],
  promises: [
    { text: "You will send the proposal with storage costs", direction: "i_owe" },
    { text: "Lalitha will send the category list photo", direction: "they_owe" },
  ],
  hesitations: ["Brochures are confidential"],
  upsell: ["Year-wise archive and backup"],
};

describe("buildMindmap", () => {
  it("puts the call in the centre and one hub per non-empty branch", () => {
    const g = buildMindmap(input);
    expect(g.nodes[0]).toEqual({ id: "core", label: "Annapurna Bakers (Lalitha Iyer)", kind: "core" });
    const hubs = g.edges.filter((e) => e.from === "core").map((e) => e.to);
    expect(hubs).toEqual(["client", "decisions", "promises", "hesitations", "upsell"]);
  });

  it("colours children by kind and skips self, mentioned and duplicates", () => {
    const g = buildMindmap(input);
    const kids = (hub: string) =>
      g.edges.filter((e) => e.from === hub).map((e) => g.nodes.find((n) => n.id === e.to)!);
    expect(kids("client").map((n) => n.label)).toEqual(["Lalitha Iyer"]);
    expect(kids("decisions")).toHaveLength(1);
    expect(kids("promises").every((n) => n.kind === "promise")).toBe(true);
    expect(kids("hesitations")[0].kind).toBe("hesitation");
    expect(kids("upsell")[0].kind).toBe("upsell");
  });

  it("is deterministic and every edge points at a node", () => {
    const a = buildMindmap(input);
    const b = buildMindmap(input);
    expect(a).toEqual(b);
    const ids = new Set(a.nodes.map((n) => n.id));
    expect(ids.size).toBe(a.nodes.length);
    a.edges.forEach((e) => {
      expect(ids.has(e.from)).toBe(true);
      expect(ids.has(e.to)).toBe(true);
    });
  });

  it("returns only the core node when nothing was extracted", () => {
    const g = buildMindmap({ title: "Empty call" });
    expect(g.nodes).toHaveLength(1);
    expect(g.edges).toHaveLength(0);
  });

  it("clips long labels", () => {
    expect(clip("a".repeat(100), 20)).toHaveLength(20);
    expect(clip("short")).toBe("short");
  });
});
