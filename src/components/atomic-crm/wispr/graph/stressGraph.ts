// Dev-only: a generated 1,000 node graph to check the canvas stays smooth (PRD 13: 1,000 nodes
// at 60fps). Loaded only behind import.meta.env.DEV, never shipped as data.
import { nodeRadius, YOU, type GraphData, type GraphLink, type GraphNode } from "./graphModel";

export function makeStressGraph(n = 1000): GraphData {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const statuses = ["hot", "warm", "cold", "cold", "in-contract"];
  const nodes: GraphNode[] = [
    {
      id: YOU,
      kind: "you",
      label: "You",
      recordId: null,
      status: null,
      companyId: null,
      relationshipType: null,
      nbMeetings: 0,
      radius: 16,
      firstSeen: null,
    },
  ];
  const links: GraphLink[] = [];
  for (let i = 1; i <= n; i++) {
    const nb = Math.floor(rnd() ** 3 * 12);
    nodes.push({
      id: `s${i}`,
      kind: "contact",
      label: `Person ${i}`,
      recordId: null,
      status: statuses[Math.floor(rnd() * statuses.length)],
      companyId: null,
      relationshipType: null,
      nbMeetings: nb,
      radius: nodeRadius(nb),
      firstSeen: null,
    });
    // Each person links to you or to an earlier person, plus a few cross links.
    const target = i < 60 || rnd() < 0.08 ? YOU : `s${1 + Math.floor(rnd() * (i - 1))}`;
    links.push(link(`s${i}`, target, rnd()));
    if (rnd() < 0.3 && i > 2)
      links.push(link(`s${i}`, `s${1 + Math.floor(rnd() * (i - 1))}`, rnd()));
  }
  return { nodes, links };
}

const link = (a: string, b: string, s: number): GraphLink => ({
  id: `${a}-${b}`,
  source: a,
  target: b,
  kind: s > 0.85 ? "introduced" : "met_together",
  strength: 0.2 + s * 0.7,
  directed: s > 0.85,
  evidence: null,
  meetingId: null,
  count: 1,
  date: null,
});
