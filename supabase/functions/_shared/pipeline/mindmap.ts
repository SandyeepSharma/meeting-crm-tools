// Mind map JSON from the extraction (PRD 10.3 step 8, 7.5.5). Deterministic, no model call.
// Layout follows the live tldraw example: core in the centre, Client and Scope on the left,
// Data and Decisions on the right, Upsell below right, Promises and Hesitations at the bottom.
import type { Extraction } from "./types.ts";

export type MindmapNode = { id: string; label: string; kind: string; x: number; y: number };
export type MindmapEdge = { id: string; from: string; to: string };
export type MindmapGraph = { nodes: MindmapNode[]; edges: MindmapEdge[] };

const short = (s: string, n = 70) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "..." : t;
};

export function buildMindmap(
  title: string,
  ex: Pick<Extraction, "one_liner" | "topics" | "decisions" | "people" | "companies" | "promises" | "upsell" | "follow_up" | "constraints">,
  hesitations: string[] = [],
): MindmapGraph {
  const nodes: MindmapNode[] = [];
  const edges: MindmapEdge[] = [];
  const add = (parent: string | null, id: string, label: string, kind: string, x: number, y: number) => {
    nodes.push({ id, label: short(label), kind, x, y });
    if (parent) edges.push({ id: `e-${parent}-${id}`, from: parent, to: id });
  };

  add(null, "core", `${title}${ex.one_liner ? `: ${short(ex.one_liner, 90)}` : ""}`, "core", 0, 0);

  const column = (
    group: string,
    label: string,
    kind: string,
    items: string[],
    x: number,
    y: number,
    step = 70,
  ) => {
    if (!items.length) return;
    add("core", group, label, kind, x, y);
    items.slice(0, 6).forEach((it, i) => add(group, `${group}-${i}`, it, kind, x + (x < 0 ? -40 : 40), y + (i + 1) * step));
  };

  const clientItems = [
    ...ex.companies.map((c) => c.name + (c.sector ? ` (${c.sector})` : "")),
    ...ex.people.filter((p) => p.present).map((p) => p.name + (p.role ? `, ${p.role}` : "")),
  ];
  column("client", "Client", "client", clientItems, -560, -320);
  column("scope", "Scope", "scope", ex.topics.map((t) => t.title), -560, 80);
  column("data", "Data and constraints", "data", ex.constraints ?? [], 560, -320);
  column("decisions", "Decisions", "decision", ex.decisions.map((d) => d.text), 560, 80);
  column("upsell", "Upsell", "upsell", ex.upsell.map((u) => u.title), 560, 500);
  column("promises", "Promises", "promise", ex.promises.map((p) => p.text), -280, 560);
  column("hesitations", "Hesitations", "hesitation", hesitations, 120, 560);
  if (ex.follow_up?.reason) {
    add("core", "next", `Next: ${ex.follow_up.suggested_date ? ex.follow_up.suggested_date + ", " : ""}${ex.follow_up.reason}`, "next", 0, -360);
  }
  return { nodes, edges };
}
