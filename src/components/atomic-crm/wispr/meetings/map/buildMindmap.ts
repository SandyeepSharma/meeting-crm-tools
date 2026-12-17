// Builds the call mind map (PRD 7.5.5) from what was extracted, when no saved map exists.
// Pure and deterministic: same input, same node ids, same order.
import type { MindmapGraph, MindmapNodeKind } from "../../types";

export type MindmapInput = {
  title: string;
  client?: string | null;
  participants?: { name: string; role?: string | null }[];
  topics?: string[];
  decisions?: string[];
  promises?: { text: string; direction?: string | null }[];
  hesitations?: string[];
  upsell?: string[];
  nextSteps?: string[];
};

const MAX_LABEL = 70;
const MAX_PER_BRANCH = 6;

export const clip = (s: string, max = MAX_LABEL) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 3)}...` : t;
};

const unique = (xs: string[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = x.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export const buildMindmap = (input: MindmapInput): MindmapGraph => {
  const nodes: MindmapGraph["nodes"] = [{ id: "core", label: clip(input.title, 60), kind: "core" }];
  const edges: MindmapGraph["edges"] = [];

  const branch = (
    key: string,
    label: string,
    kind: MindmapNodeKind,
    items: string[],
  ) => {
    const list = unique(items).slice(0, MAX_PER_BRANCH);
    if (!list.length) return;
    const hub = `${key}`;
    nodes.push({ id: hub, label, kind });
    edges.push({ id: `core-${hub}`, from: "core", to: hub });
    list.forEach((text, i) => {
      const id = `${key}-${i}`;
      nodes.push({ id, label: clip(text), kind });
      edges.push({ id: `${hub}-${id}`, from: hub, to: id });
    });
  };

  const people = (input.participants ?? [])
    .filter((p) => p.role !== "self" && p.role !== "mentioned")
    .map((p) => p.name);
  branch("client", input.client ? clip(input.client, 40) : "Client", "client", people);
  branch("scope", "Scope", "scope", input.topics ?? []);
  branch("decisions", "Decisions", "decision", input.decisions ?? []);
  branch(
    "promises",
    "Promises",
    "promise",
    (input.promises ?? []).map((p) => p.text),
  );
  branch("hesitations", "Hesitations", "hesitation", input.hesitations ?? []);
  branch("upsell", "Upsell", "upsell", input.upsell ?? []);
  branch("next", "Next steps", "next", input.nextSteps ?? []);

  return { nodes, edges };
};
