// Client-safe TL;DR mind map for the notes: plain inline SVG, so it prints to PDF and survives
// in the self-contained HTML file. It is built with the same buildMindmap as the Map tab, but
// only from client-safe inputs (names, topics, decisions, promises from both sides). The saved
// map is not used because it can hold internal nodes (hesitations, upsell, constraints).
import { buildMindmap } from "./map/buildMindmap";
import type { MindmapNodeKind } from "../types";
import { MAP_COLORS, MAP_FONT, MAP_LINE, wrapText } from "./mindmapStyle";

const COLORS = MAP_COLORS;
const FONT = MAP_FONT;
const LINE = MAP_LINE;
const wrap = wrapText;

type Box = { id: string; kind: MindmapNodeKind; lines: string[]; x: number; y: number; w: number; h: number; hub: boolean };

export const ClientMindmap = ({
  title,
  client,
  topics,
  decisions,
  promises,
}: {
  title: string;
  client: string;
  topics: string[];
  decisions: string[];
  promises: string[];
}) => {
  const g = buildMindmap({
    title,
    participants: [{ name: client, role: "attendee" }],
    topics,
    decisions,
    promises: promises.map((text) => ({ text })),
  });
  const hubs = g.edges.filter((e) => e.from === "core").map((e) => e.to);
  const kids = (id: string) => g.edges.filter((e) => e.from === id).map((e) => e.to);
  const node = (id: string) => g.nodes.find((n) => n.id === id)!;

  const X_HUB = 250;
  const X_LEAF = 450;
  const LEAF_W = 300;
  const boxes: Box[] = [];
  const links: [Box, Box][] = [];
  let y = 0;
  const hubBoxes: Box[] = [];
  for (const h of hubs) {
    const leaves = kids(h).map((id) => {
      const n = node(id);
      const lines = wrap(n.label, 40);
      const hgt = lines.length * LINE + 14;
      const b: Box = { id, kind: n.kind, lines, x: X_LEAF, y, w: LEAF_W, h: hgt, hub: false };
      y += hgt + 8;
      return b;
    });
    if (!leaves.length) continue;
    const top = leaves[0].y;
    const bottom = leaves[leaves.length - 1].y + leaves[leaves.length - 1].h;
    const hn = node(h);
    const hb: Box = { id: h, kind: hn.kind, lines: wrap(hn.label, 18), x: X_HUB, y: (top + bottom) / 2 - 18, w: 160, h: 36, hub: true };
    hubBoxes.push(hb);
    boxes.push(hb, ...leaves);
    leaves.forEach((l) => links.push([hb, l]));
    y += 14;
  }
  const total = Math.max(y - 22, 40);
  const core: Box = { id: "core", kind: "core", lines: wrap(node("core").label, 22), x: 0, y: total / 2 - 30, w: 190, h: 60, hub: true };
  hubBoxes.forEach((hb) => links.push([core, hb]));
  boxes.push(core);
  const W = X_LEAF + LEAF_W;

  return (
    <svg
      viewBox={`-4 -4 ${W + 8} ${total + 8}`}
      width="100%"
      role="img"
      aria-label="Mind map of the call"
      style={{ display: "block", maxWidth: "100%", height: "auto", fontFamily: "inherit", breakInside: "avoid" }}
    >
      {links.map(([a, b], i) => (
        <path
          key={i}
          d={`M${a.x + a.w} ${a.y + a.h / 2} C ${a.x + a.w + 30} ${a.y + a.h / 2}, ${b.x - 30} ${b.y + b.h / 2}, ${b.x} ${b.y + b.h / 2}`}
          fill="none"
          stroke="#b9b9b9"
          strokeWidth={1.4}
        />
      ))}
      {boxes.map((b) => {
        const c = COLORS[b.kind] ?? "#555";
        const core = b.kind === "core";
        return (
          <g key={b.id}>
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx={9}
              fill={core ? c : b.hub ? `${c}14` : "#fff"}
              stroke={c}
              strokeWidth={b.hub || core ? 1.6 : 1.1}
            />
            {b.lines.map((l, i) => (
              <text
                key={i}
                x={b.x + b.w / 2}
                y={b.y + b.h / 2 + (i - (b.lines.length - 1) / 2) * LINE + FONT * 0.35}
                textAnchor="middle"
                fontSize={FONT}
                fontWeight={b.hub || core ? 600 : 400}
                fill={core ? "#fff" : b.hub ? c : "#1a1a1a"}
              >
                {l}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
};
