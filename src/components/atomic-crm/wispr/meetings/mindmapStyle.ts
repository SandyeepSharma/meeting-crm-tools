// The look of the clean client mind map (ShareMindmap, used in the PDF notes), shared with the Map tab:
// same colours, type, box shapes and column layout (centre, branch headings, leaves).
import type { MindmapGraph, MindmapNodeKind } from "../types";

export const MAP_COLORS: Partial<Record<MindmapNodeKind, string>> = {
  core: "#1a1a1a",
  client: "#2f5fd0",
  scope: "#7c6cb0",
  decision: "#1a1a1a",
  promise: "#c76a1a",
  // internal branches that only the Map tab shows
  data: "#4f6b7a",
  hesitation: "#c0392b",
  upsell: "#2f8f5b",
  next: "#7a7a7a",
};

export const MAP_FONT = 13;
export const MAP_LINE = 16;
export const MAP_EDGE = "#b9b9b9";

export const wrapText = (text: string, max: number) => {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(" ")) {
    if ((cur + " " + w).trim().length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
};

export type MapBox = { id: string; kind: MindmapNodeKind; lines: string[]; x: number; y: number; w: number; h: number; depth: number };

const COLS = { x: [0, 250, 450, 790, 1130], w: [190, 160, 300, 300, 300], chars: [22, 18, 40, 40, 40] };
const COMPACT = { w: [340, 220, 312, 284, 256], x: [0, 0, 28, 56, 84], chars: [34, 24, 38, 34, 30] };

/**
 * Column layout like the client map. Wide: left to right in columns, parents centred on their children.
 * Compact (phones): one narrow column, each branch heading followed by its items, indented.
 */
export function layoutColumns(graph: MindmapGraph, compact = false): { boxes: MapBox[]; width: number; height: number } {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const kids = (id: string) => graph.edges.filter((e) => e.from === id && byId.has(e.to)).map((e) => e.to);
  const cfg = compact ? COMPACT : COLS;
  const at = <T,>(arr: T[], d: number) => arr[Math.min(d, arr.length - 1)];
  const seen = new Set<string>();
  const boxes: MapBox[] = [];
  let y = 0;

  const make = (id: string, depth: number): MapBox => {
    const n = byId.get(id)!;
    const lines = wrapText(n.label, at(cfg.chars, depth));
    const h = depth === 0 ? 60 : depth === 1 ? Math.max(36, lines.length * MAP_LINE + 14) : lines.length * MAP_LINE + 14;
    return { id, kind: n.kind, lines, x: at(cfg.x, depth) + (compact || depth < cfg.x.length ? 0 : (depth - cfg.x.length + 1) * 340), y: 0, w: at(cfg.w, depth), h, depth };
  };

  const place = (id: string, depth: number): MapBox => {
    seen.add(id);
    const box = make(id, depth);
    const children = kids(id).filter((c) => !seen.has(c));
    if (compact) {
      box.y = y;
      y += box.h + 8;
      boxes.push(box);
      children.forEach((c) => place(c, depth + 1));
      return box;
    }
    if (!children.length) {
      box.y = y;
      y += box.h + 8;
      boxes.push(box);
      return box;
    }
    const placed = children.map((c) => place(c, depth + 1));
    const top = placed[0].y;
    const last = placed[placed.length - 1];
    box.y = (top + last.y + last.h) / 2 - box.h / 2;
    boxes.push(box);
    return box;
  };

  if (!byId.has("core")) return { boxes: [], width: 0, height: 0 };
  const hubs = kids("core");
  if (compact) {
    const core = make("core", 0);
    seen.add("core");
    core.y = 0;
    y = core.h + 14;
    boxes.push(core);
    for (const h of hubs) {
      place(h, 1);
      y += 6;
    }
  } else {
    for (const h of hubs) {
      place(h, 1);
      y += 14;
    }
  }
  // nodes added by hand that hang from nothing
  const loose = graph.nodes.filter((n) => !seen.has(n.id) && n.id !== "core");
  for (const n of loose) place(n.id, 1);
  const bottom = Math.max(...boxes.map((b) => b.y + b.h), 40);
  if (!compact) {
    const core = make("core", 0);
    core.y = bottom / 2 - core.h / 2;
    boxes.push(core);
  }
  const width = Math.max(...boxes.map((b) => b.x + b.w));
  return { boxes, width, height: bottom };
}
