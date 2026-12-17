// Builds the people graph (PRD 7.13) from CRM rows: you in the middle, contacts sized by
// meetings and coloured by status, optional company squares. Edges come from the
// `relationships` table (from_contact_id null = you) plus shared meeting attendance.
// Private meetings never feed the graph (PRD 6.5).
import type { Identifier } from "ra-core";
import type { Relationship, RelationshipKind } from "../types";

export const YOU = "you";
export const contactNodeId = (id: Identifier) => `c${id}`;
export const companyNodeId = (id: Identifier) => `co${id}`;

export type GraphContact = {
  id: Identifier;
  first_name?: string | null;
  last_name?: string | null;
  status?: string | null;
  nb_meetings?: number | null;
  company_id?: Identifier | null;
  company_name?: string | null;
  relationship_type?: string | null;
  first_seen?: string | null;
  network_strength?: number | null;
};

export type GraphMeeting = {
  id: Identifier;
  title?: string | null;
  started_at: string | null;
  is_private?: boolean | null;
};

export type GraphParticipant = {
  meeting_id: Identifier;
  contact_id: Identifier | null;
};

export type GraphNodeKind = "you" | "contact" | "company";

export type GraphNode = {
  id: string;
  kind: GraphNodeKind;
  label: string;
  recordId: Identifier | null;
  status: string | null;
  companyId: Identifier | null;
  relationshipType: string | null;
  nbMeetings: number;
  radius: number;
  firstSeen: string | null;
  // set by the force engine
  x?: number;
  y?: number;
  fx?: number;
  fy?: number;
};

export type GraphLinkKind = RelationshipKind | "met_together" | "works_at";

/** Edge kind groups used by the filter chips. */
export type EdgeGroup = "met" | "introduced" | "works" | "knows" | "company";

export const EDGE_GROUPS: { key: EdgeGroup; label: string }[] = [
  { key: "met", label: "Met" },
  { key: "introduced", label: "Introduced" },
  { key: "works", label: "Works with" },
  { key: "knows", label: "Knows" },
  { key: "company", label: "Works at" },
];

export const edgeGroupOf = (kind: GraphLinkKind): EdgeGroup =>
  kind === "met_with" || kind === "met_together"
    ? "met"
    : kind === "introduced" || kind === "referred"
      ? "introduced"
      : kind === "works_with" || kind === "reports_to"
        ? "works"
        : kind === "works_at"
          ? "company"
          : "knows";

export type GraphLink = {
  id: string;
  source: string;
  target: string;
  kind: GraphLinkKind;
  strength: number;
  directed: boolean;
  evidence: string | null;
  meetingId: Identifier | null;
  /** Shared meetings behind an attendance edge. */
  count: number;
  date: string | null;
};

export type GraphData = { nodes: GraphNode[]; links: GraphLink[] };

export type BuildOptions = {
  showCompanies?: boolean;
  /** Only edges from the last N days; null for all time. */
  windowDays?: number | null;
  now?: Date;
  companies?: { id: Identifier; name: string }[];
};

export const contactName = (c: GraphContact) =>
  `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "Unnamed";

export const nodeRadius = (nbMeetings: number) =>
  4 + Math.min(10, Math.sqrt(Math.max(0, nbMeetings)) * 2.6);

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const DIRECTED: GraphLinkKind[] = ["introduced", "referred", "reports_to"];

export function buildGraph(
  contacts: GraphContact[],
  relationships: Pick<
    Relationship,
    | "id"
    | "from_contact_id"
    | "to_contact_id"
    | "kind"
    | "strength"
    | "evidence_quote"
    | "source_meeting_id"
    | "created_at"
  >[],
  participants: GraphParticipant[],
  meetings: GraphMeeting[],
  opts: BuildOptions = {},
): GraphData {
  const now = opts.now ?? new Date();
  const since =
    opts.windowDays != null
      ? now.getTime() - opts.windowDays * 86400000
      : -Infinity;
  const inWindow = (date: string | null | undefined) =>
    since === -Infinity || (date != null && new Date(date).getTime() >= since);

  const meetingById = new Map(meetings.map((m) => [String(m.id), m]));
  const nodes: GraphNode[] = [
    {
      id: YOU,
      kind: "you",
      label: "You",
      recordId: null,
      status: null,
      companyId: null,
      relationshipType: null,
      nbMeetings: meetings.length,
      radius: 11,
      firstSeen: null,
    },
  ];
  const known = new Set<string>([YOU]);
  for (const c of contacts) {
    const id = contactNodeId(c.id);
    known.add(id);
    const nb = c.nb_meetings ?? 0;
    nodes.push({
      id,
      kind: "contact",
      label: contactName(c),
      recordId: c.id,
      status: c.status ?? null,
      companyId: c.company_id ?? null,
      relationshipType: c.relationship_type ?? null,
      nbMeetings: nb,
      radius: nodeRadius(nb),
      firstSeen: c.first_seen ?? null,
    });
  }

  const links: GraphLink[] = [];
  const explicitPairs = new Set<string>();

  for (const r of relationships) {
    const source =
      r.from_contact_id == null ? YOU : contactNodeId(r.from_contact_id);
    const target = contactNodeId(r.to_contact_id);
    if (!known.has(source) || !known.has(target) || source === target) continue;
    const meetingDate = r.source_meeting_id
      ? meetingById.get(String(r.source_meeting_id))?.started_at
      : null;
    if (r.source_meeting_id && meetingById.get(String(r.source_meeting_id))?.is_private)
      continue;
    const date = meetingDate ?? r.created_at ?? null;
    if (!inWindow(date)) continue;
    const pk = pairKey(source, target);
    explicitPairs.add(pk);
    // The pipeline can extract the same tie from several calls: keep one line per pair and kind.
    const dup = links.find((l) => l.kind === r.kind && pairKey(l.source, l.target) === pk);
    if (dup) {
      dup.strength = Math.max(dup.strength, r.strength ?? 0.5);
      dup.evidence = dup.evidence ?? r.evidence_quote ?? null;
      dup.meetingId = dup.meetingId ?? r.source_meeting_id ?? null;
      if (date && (!dup.date || date > dup.date)) dup.date = date;
      continue;
    }
    links.push({
      id: `r${r.id}`,
      source,
      target,
      kind: r.kind,
      strength: r.strength ?? 0.5,
      directed: DIRECTED.includes(r.kind),
      evidence: r.evidence_quote ?? null,
      meetingId: r.source_meeting_id ?? null,
      count: 0,
      date,
    });
  }

  // Shared attendance: everyone in the same (non-private) call is connected, and you were
  // in every call you recorded.
  const byMeeting = new Map<string, Set<string>>();
  for (const p of participants) {
    if (p.contact_id == null) continue;
    const m = meetingById.get(String(p.meeting_id));
    if (!m || m.is_private || !inWindow(m.started_at)) continue;
    const cid = contactNodeId(p.contact_id);
    if (!known.has(cid)) continue;
    let set = byMeeting.get(String(m.id));
    if (!set) byMeeting.set(String(m.id), (set = new Set()));
    set.add(cid);
  }
  const shared = new Map<
    string,
    { a: string; b: string; count: number; last: string | null; meetingId: Identifier }
  >();
  const bump = (a: string, b: string, m: GraphMeeting) => {
    const k = pairKey(a, b);
    const prev = shared.get(k);
    const last =
      prev?.last && m.started_at && prev.last > m.started_at
        ? prev.last
        : (m.started_at ?? prev?.last ?? null);
    shared.set(k, {
      a,
      b,
      count: (prev?.count ?? 0) + 1,
      last,
      meetingId: m.id,
    });
  };
  for (const [mid, set] of byMeeting) {
    const m = meetingById.get(mid)!;
    const ids = [...set];
    for (let i = 0; i < ids.length; i++) {
      bump(YOU, ids[i], m);
      for (let j = i + 1; j < ids.length; j++) bump(ids[i], ids[j], m);
    }
  }
  const strengthOf = new Map(
    contacts.map((c) => [contactNodeId(c.id), c.network_strength ?? null]),
  );
  for (const [k, s] of shared) {
    if (explicitPairs.has(k)) {
      // Keep one line per pair: fold the shared calls into the explicit edge.
      for (const l of links)
        if (pairKey(l.source, l.target) === k) l.count = Math.max(l.count, s.count);
      continue;
    }
    const withYou = s.a === YOU || s.b === YOU;
    const other = s.a === YOU ? s.b : s.a;
    links.push({
      id: `m${k}`,
      source: withYou ? YOU : s.a,
      target: withYou ? other : s.b,
      kind: withYou ? "met_with" : "met_together",
      strength: withYou
        ? (strengthOf.get(other) ?? Math.min(1, 0.3 + 0.15 * s.count))
        : Math.min(1, 0.3 + 0.15 * s.count),
      directed: false,
      evidence: null,
      meetingId: s.meetingId,
      count: s.count,
      date: s.last,
    });
  }

  if (opts.showCompanies) {
    for (const co of opts.companies ?? []) {
      const members = contacts.filter(
        (c) => c.company_id != null && String(c.company_id) === String(co.id),
      );
      if (!members.length) continue;
      const id = companyNodeId(co.id);
      nodes.push({
        id,
        kind: "company",
        label: co.name,
        recordId: co.id,
        status: null,
        companyId: co.id,
        relationshipType: null,
        nbMeetings: 0,
        radius: 6,
        firstSeen: null,
      });
      for (const c of members)
        links.push({
          id: `w${c.id}-${co.id}`,
          source: contactNodeId(c.id),
          target: id,
          kind: "works_at",
          strength: 0.4,
          directed: false,
          evidence: null,
          meetingId: null,
          count: 0,
          date: null,
        });
    }
  }

  return { nodes, links };
}

export type GraphFilters = {
  statuses: string[];
  relationshipTypes: string[];
  companyId: string | null;
  edgeGroups: EdgeGroup[];
};

/** Hide contacts and edges the filters rule out. You always stay. */
export function filterGraph(g: GraphData, f: GraphFilters): GraphData {
  const keep = new Set<string>();
  for (const n of g.nodes) {
    if (n.kind === "you") keep.add(n.id);
    else if (n.kind === "company") {
      if (!f.companyId || String(n.recordId) === f.companyId) keep.add(n.id);
    } else {
      if (f.statuses.length && !f.statuses.includes(n.status ?? "")) continue;
      if (
        f.relationshipTypes.length &&
        !f.relationshipTypes.includes(n.relationshipType ?? "")
      )
        continue;
      if (f.companyId && String(n.companyId ?? "") !== f.companyId) continue;
      keep.add(n.id);
    }
  }
  const links = g.links.filter(
    (l) =>
      keep.has(l.source) &&
      keep.has(l.target) &&
      (f.edgeGroups.length === 0 || f.edgeGroups.includes(edgeGroupOf(l.kind))),
  );
  return { nodes: g.nodes.filter((n) => keep.has(n.id)), links };
}

/** "Pallavi introduced Gaurav Pillai", "You met Siddharth Sethi in 3 calls". */
export function edgeSentence(l: GraphLink, nameOf: (id: string) => string) {
  const a = nameOf(l.source);
  const b = nameOf(l.target);
  const calls = l.count > 0 ? ` in ${l.count} call${l.count === 1 ? "" : "s"}` : "";
  switch (l.kind) {
    case "introduced":
      return `${a} introduced ${b}`;
    case "referred":
      return `${a} referred ${b}`;
    case "reports_to":
      return `${a} reports to ${b}`;
    case "works_with":
      return `${a} works with ${b}`;
    case "knows":
      return `${a} knows ${b}`;
    case "mentioned":
      return `${a} mentioned ${b}`;
    case "met_with":
      return `${a === "You" ? "You" : a} met ${b}${calls}`;
    case "met_together":
      return `${a} and ${b} were on ${l.count} call${l.count === 1 ? "" : "s"} together`;
    case "works_at":
      return `${a} works at ${b}`;
  }
}

export const linkEnds = (l: { source: unknown; target: unknown }) => {
  const id = (v: unknown) =>
    typeof v === "object" && v != null ? (v as { id: string }).id : String(v);
  return [id(l.source), id(l.target)] as const;
};
