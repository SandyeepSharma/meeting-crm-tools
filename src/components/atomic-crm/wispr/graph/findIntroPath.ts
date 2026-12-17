// Warmest intro path (PRD 7.13, Affinity pattern): from you to a target person through the
// strongest chain of relationships. Pure, so it can be tested without the canvas.
//
// Edges are treated as undirected (an intro can travel both ways). The cost of a hop is
// -ln(strength), so the path with the highest product of strengths wins: two strong hops
// (0.9 x 0.9 = 0.81) beat one weak direct tie (0.3). A tiny hop penalty breaks ties towards
// shorter chains.

export type IntroEdge = {
  source: string;
  target: string;
  strength: number;
  kind?: string;
  label?: string;
};

export type IntroHop = {
  from: string;
  to: string;
  strength: number;
  kind?: string;
  label?: string;
};

export type IntroPath = {
  nodes: string[];
  hops: IntroHop[];
  /** Product of hop strengths, 0 to 1. */
  warmth: number;
};

const MIN_STRENGTH = 0.05;
const HOP_PENALTY = 0.02;

const clamp = (s: number) =>
  Math.min(1, Math.max(MIN_STRENGTH, Number.isFinite(s) ? s : MIN_STRENGTH));

export function findIntroPath(
  edges: IntroEdge[],
  from: string,
  to: string,
): IntroPath | null {
  if (from === to) return { nodes: [from], hops: [], warmth: 1 };

  // Adjacency with the strongest edge kept per pair.
  const adj = new Map<string, Map<string, IntroEdge>>();
  const add = (a: string, b: string, e: IntroEdge) => {
    if (a === b) return;
    let m = adj.get(a);
    if (!m) adj.set(a, (m = new Map()));
    const prev = m.get(b);
    if (!prev || clamp(e.strength) > clamp(prev.strength)) m.set(b, e);
  };
  for (const e of edges) {
    add(e.source, e.target, e);
    add(e.target, e.source, e);
  }
  if (!adj.has(from) || !adj.has(to)) return null;

  // Dijkstra with a binary heap.
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const heap: [number, string][] = [[0, from]];
  const push = (item: [number, string]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };

  const done = new Set<string>();
  while (heap.length) {
    const [d, u] = pop();
    if (done.has(u)) continue;
    done.add(u);
    if (u === to) break;
    for (const [v, e] of adj.get(u) ?? []) {
      if (done.has(v)) continue;
      const nd = d - Math.log(clamp(e.strength)) + HOP_PENALTY;
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd);
        prev.set(v, u);
        push([nd, v]);
      }
    }
  }
  if (!done.has(to)) return null;

  const nodes = [to];
  while (nodes[0] !== from) nodes.unshift(prev.get(nodes[0])!);
  const hops: IntroHop[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const e = adj.get(nodes[i])!.get(nodes[i + 1])!;
    hops.push({
      from: nodes[i],
      to: nodes[i + 1],
      strength: e.strength,
      kind: e.kind,
      label: e.label,
    });
  }
  const warmth = hops.reduce((w, h) => w * clamp(h.strength), 1);
  return { nodes, hops, warmth };
}
