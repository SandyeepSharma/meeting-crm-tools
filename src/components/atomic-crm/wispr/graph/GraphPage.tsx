// People graph (PRD 7.13): who connects to whom, the warmest intro path to anyone, and the
// strongest ties this month. Edges come from `relationships` plus shared call attendance.
import { useGetList } from "ra-core";
import { ArrowRight, Route, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import type { Company, Contact } from "../../types";
import { useRightPane } from "../layout/RightPaneContext";
import type { MeetingListItem, MeetingParticipant, Relationship } from "../types";
import {
  Card,
  EmptyState,
  PageHeader,
  SectionLabel,
  SourceLink,
  StatusChip,
  strengthLabel,
} from "../shared/ui";
import { GraphCanvas } from "./GraphCanvas";
import { findIntroPath, type IntroPath } from "./findIntroPath";
import {
  buildGraph,
  contactNodeId,
  EDGE_GROUPS,
  edgeSentence,
  filterGraph,
  YOU,
  type EdgeGroup,
  type GraphData,
  type GraphLink,
  type GraphNode,
} from "./graphModel";

const STATUS_OPTIONS = [
  { key: "hot", label: "Hot" },
  { key: "warm", label: "Warm" },
  { key: "cold", label: "Cold" },
  { key: "in-contract", label: "In contract" },
];

const WINDOWS: { key: string; label: string; days: number | null }[] = [
  { key: "all", label: "All time", days: null },
  { key: "90", label: "90 days", days: 90 },
  { key: "30", label: "30 days", days: 30 },
  { key: "7", label: "7 days", days: 7 },
];

const SEEN_KEY = "wispr.graph.seen";

export const GraphPage = () => {
  const [params, setParams] = useSearchParams();
  const { openContact, openCompany, close } = useRightPane();

  const { data: contacts, isPending: p1 } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 2000 },
    sort: { field: "id", order: "ASC" },
  });
  const { data: relationships, isPending: p2 } = useGetList<Relationship>(
    "relationships",
    { pagination: { page: 1, perPage: 5000 }, sort: { field: "id", order: "ASC" } },
  );
  const { data: participants, isPending: p3 } = useGetList<MeetingParticipant>(
    "meeting_participants",
    { pagination: { page: 1, perPage: 10000 }, sort: { field: "id", order: "ASC" } },
  );
  const { data: meetings, isPending: p4 } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 2000 },
    sort: { field: "started_at", order: "DESC" },
  });
  const { data: companies } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "name", order: "ASC" },
  });
  const isPending = p1 || p2 || p3 || p4;

  // Filters
  const [statuses, setStatuses] = useState<string[]>([]);
  const [edgeGroups, setEdgeGroups] = useState<EdgeGroup[]>([]);
  const [relType, setRelType] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [windowKey, setWindowKey] = useState("all");
  const [showCompanies, setShowCompanies] = useState(false);
  const [stress, setStress] = useState<GraphData | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [targetId, setTargetId] = useState<string | null>(() => {
    const to = params.get("to");
    return to ? contactNodeId(to) : null;
  });

  const fullGraph = useMemo(() => {
    if (!contacts) return null;
    return buildGraph(
      contacts,
      relationships ?? [],
      participants ?? [],
      meetings ?? [],
      {
        showCompanies,
        windowDays: WINDOWS.find((w) => w.key === windowKey)?.days ?? null,
        companies: (companies ?? []).map((c) => ({ id: c.id, name: c.name })),
      },
    );
  }, [contacts, relationships, participants, meetings, companies, showCompanies, windowKey]);

  const graph = useMemo(() => {
    if (stress) return stress;
    if (!fullGraph) return null;
    return filterGraph(fullGraph, {
      statuses,
      relationshipTypes: relType ? [relType] : [],
      companyId: companyId || null,
      edgeGroups,
    });
  }, [fullGraph, stress, statuses, relType, companyId, edgeGroups]);

  const nodeById = useMemo(
    () => new Map((graph?.nodes ?? []).map((n) => [n.id, n])),
    [graph],
  );
  const nameOf = (id: string) => (id === YOU ? "You" : (nodeById.get(id)?.label ?? "Someone"));

  // New nodes pulse once: anything not seen on a previous visit.
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const seenDone = useRef(false);
  useEffect(() => {
    if (seenDone.current || !fullGraph || isPending) return;
    seenDone.current = true;
    const ids = fullGraph.nodes.filter((n) => n.kind === "contact").map((n) => n.id);
    let seen: string[] | null = null;
    try {
      seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null");
    } catch {
      seen = null;
    }
    const fresh = seen
      ? ids.filter((id) => !seen!.includes(id))
      : fullGraph.nodes
          .filter(
            (n) =>
              n.kind === "contact" &&
              n.firstSeen &&
              Date.now() - new Date(n.firstSeen).getTime() < 3 * 86400000,
          )
          .map((n) => n.id);
    setNewIds(new Set(fresh));
    localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
  }, [fullGraph, isPending]);

  // ?focus=<contactId> centres that node.
  const focusParam = params.get("focus");
  useEffect(() => {
    if (!focusParam || !contacts) return;
    const id = contactNodeId(focusParam);
    setSelectedId(id);
    setFocus({ id, n: Date.now() });
    openContact(focusParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusParam, contacts]);

  const select = (node: GraphNode | null, centre = false) => {
    if (!node) {
      setSelectedId(null);
      close();
      return;
    }
    setSelectedId(node.id);
    if (centre) setFocus({ id: node.id, n: Date.now() });
    if (node.kind === "contact" && node.recordId != null) openContact(node.recordId);
    else if (node.kind === "company" && node.recordId != null) openCompany(node.recordId);
    else close();
  };

  const path: IntroPath | null = useMemo(() => {
    if (!graph || !targetId || !nodeById.has(targetId)) return null;
    return findIntroPath(
      graph.links.map((l) => ({
        source: l.source,
        target: l.target,
        strength: l.strength,
        kind: l.kind,
      })),
      YOU,
      targetId,
    );
  }, [graph, targetId, nodeById]);

  const setTarget = (id: string | null) => {
    setTargetId(id);
    const next = new URLSearchParams(params);
    if (id) next.set("to", id.slice(1));
    else next.delete("to");
    setParams(next, { replace: true });
  };

  const toggle = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  const relTypes = useMemo(
    () =>
      [...new Set((contacts ?? []).map((c) => c.relationship_type).filter(Boolean))] as string[],
    [contacts],
  );

  if (isPending || !graph) {
    return (
      <div>
        <PageHeader title="People graph" />
        <Skeleton className="h-[520px] w-full rounded-[14px]" />
      </div>
    );
  }

  const contactCount = graph.nodes.filter((n) => n.kind === "contact").length;

  return (
    <div className="flex flex-col">
      <PageHeader
        title="People graph"
        subtitle="Everyone named across your business calls. Click a person to see how they connect."
        actions={
          <>
            <GraphSearch nodes={graph.nodes} onPick={(n) => select(n, true)} />
            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={async () => {
                  if (stress) return setStress(null);
                  const { makeStressGraph } = await import("./stressGraph");
                  setStress(makeStressGraph(1000));
                }}
                className="h-9 rounded-lg border border-dashed border-border px-3 text-[12px] text-ink-3 hover:bg-hover"
                data-testid="stress-toggle"
              >
                {stress ? "Back to real data" : "Dev: 1,000 nodes"}
              </button>
            )}
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <ChipGroup label="Status">
          {STATUS_OPTIONS.map((s) => (
            <Chip
              key={s.key}
              on={statuses.includes(s.key)}
              onClick={() => setStatuses(toggle(statuses, s.key))}
            >
              {s.label}
            </Chip>
          ))}
        </ChipGroup>
        <ChipGroup label="Edges">
          {EDGE_GROUPS.filter((g) => g.key !== "company" || showCompanies).map((g) => (
            <Chip
              key={g.key}
              on={edgeGroups.includes(g.key)}
              onClick={() => setEdgeGroups(toggle(edgeGroups, g.key))}
            >
              {g.label}
            </Chip>
          ))}
        </ChipGroup>
        <MiniSelect
          label="Relationship"
          value={relType}
          onChange={setRelType}
          options={[{ value: "", label: "Any type" }, ...relTypes.map((t) => ({ value: t, label: cap(t) }))]}
        />
        <MiniSelect
          label="Company"
          value={companyId}
          onChange={setCompanyId}
          options={[
            { value: "", label: "Any company" },
            ...(companies ?? []).map((c) => ({ value: String(c.id), label: c.name })),
          ]}
        />
        <MiniSelect
          label="Time window"
          value={windowKey}
          onChange={setWindowKey}
          options={WINDOWS.map((w) => ({ value: w.key, label: w.label }))}
        />
        <label className="ml-auto inline-flex min-h-9 items-center gap-2 text-[12.5px] text-ink-2">
          <Switch checked={showCompanies} onCheckedChange={(v) => setShowCompanies(!!v)} />
          Companies
        </label>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row">
        <Card className="relative h-[58dvh] min-h-[360px] min-w-0 flex-1 overflow-hidden lg:h-[calc(100dvh-250px)] lg:min-h-[460px]">
          {contactCount === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Nobody matches these filters"
                body="Clear a filter to see your network again."
              />
            </div>
          ) : (
            <GraphCanvas
              data={graph}
              selectedId={selectedId}
              pathNodes={path?.nodes ?? null}
              focusId={focus?.id ?? null}
              focusNonce={focus?.n}
              newIds={newIds}
              onNodeClick={(n) => select(n)}
              onBackgroundClick={() => select(null)}
            />
          )}
          <Legend />
          <div className="num pointer-events-none absolute right-3 top-3 text-[11px] text-ink-3">
            {contactCount.toLocaleString()} people, {graph.links.length.toLocaleString()} ties
          </div>
        </Card>

        <div className="flex w-full shrink-0 flex-col gap-4 lg:w-[300px]">
          <ConnectionsPanel
            graph={graph}
            nodeId={selectedId ?? YOU}
            nameOf={nameOf}
            onPick={(id) => {
              const n = nodeById.get(id);
              if (n) select(n, true);
            }}
          />
          <IntroChainPanel
            nodes={graph.nodes}
            targetId={targetId}
            path={path}
            nameOf={nameOf}
            onTarget={setTarget}
          />
          <StrongestTies
            graph={graph}
            meetings={meetings ?? []}
            participants={participants ?? []}
            onPick={(id) => {
              const n = nodeById.get(id);
              if (n) select(n, true);
            }}
          />
        </div>
      </div>
    </div>
  );
};

GraphPage.path = "/graph";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/[_-]/g, " ");

const ChipGroup = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
    {children}
  </div>
);

const Chip = ({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      "inline-flex h-8 items-center rounded-full border px-3 text-[12px] transition-colors md:h-7",
      on
        ? "border-accent-ink bg-accent-ink text-page"
        : "border-border bg-surface text-ink-2 hover:bg-hover",
    )}
  >
    {children}
  </button>
);

const MiniSelect = ({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) => (
  <select
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className={cn(
      "h-8 max-w-[170px] rounded-lg border border-border bg-surface px-2 text-[12.5px] md:h-7",
      value ? "text-ink" : "text-ink-3",
    )}
  >
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

const Legend = () => (
  <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-full bg-surface/90 px-3 py-1.5 text-[11px] text-ink-3">
    <span className="inline-flex items-center gap-1">
      <span className="size-2.5 rounded-full bg-accent-ink" /> You
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="size-2.5 rounded-full bg-brand-red" /> Hot
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="size-2.5 rounded-full bg-warn" /> Warm
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="size-2.5 rounded-full bg-good" /> In contract
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="size-2.5 rounded-full border border-ink-3" /> Cold
    </span>
    <span className="hidden items-center gap-1 sm:inline-flex">
      <ArrowRight className="size-3" /> Introduced
    </span>
  </div>
);

const GraphSearch = ({
  nodes,
  onPick,
}: {
  nodes: GraphNode[];
  onPick: (n: GraphNode) => void;
}) => {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return nodes
      .filter((n) => n.kind !== "you" && n.label.toLowerCase().includes(s))
      .slice(0, 8);
  }, [nodes, q]);
  const pick = (n: GraphNode) => {
    onPick(n);
    setQ(n.label);
    setOpen(false);
  };
  return (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, matches.length - 1));
          if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          if (e.key === "Enter" && matches[active]) pick(matches[active]);
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Find a person to focus"
        aria-label="Find a person to focus"
        className="h-9 w-full rounded-lg border border-border bg-surface pl-8 pr-3 text-[16px] text-ink placeholder:text-ink-3 md:text-[13px]"
      />
      {open && matches.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-hairline bg-surface py-1 shadow-lift">
          {matches.map((n, i) => (
            <li key={n.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(n)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] text-ink",
                  i === active && "bg-hover",
                )}
              >
                <span className="truncate">{n.label}</span>
                {n.kind === "company" ? (
                  <span className="text-[11px] text-ink-3">Company</span>
                ) : (
                  <StatusChip status={n.status} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const StrengthBar = ({ strength }: { strength: number }) => (
  <span
    className="inline-flex items-center gap-1.5"
    title={`Strength ${Math.round(strength * 100)} of 100`}
  >
    <span className="relative h-1.5 w-16 overflow-hidden rounded-full bg-hover">
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-accent-ink"
        style={{ width: `${Math.round(Math.min(1, strength) * 100)}%` }}
      />
    </span>
    <span className="w-12 text-[11px] text-ink-3">{strengthLabel(strength)}</span>
  </span>
);

const ConnectionsPanel = ({
  graph,
  nodeId,
  nameOf,
  onPick,
}: {
  graph: GraphData;
  nodeId: string;
  nameOf: (id: string) => string;
  onPick: (id: string) => void;
}) => {
  const links = graph.links
    .filter((l) => l.source === nodeId || l.target === nodeId)
    .sort((a, b) => b.strength - a.strength);
  const strongest = nodeId === YOU ? links.find((l) => l.kind !== "works_at") : null;
  const strongestOther = strongest
    ? strongest.source === YOU
      ? strongest.target
      : strongest.source
    : null;
  const theirLinks = strongestOther
    ? graph.links.filter(
        (l) =>
          (l.source === strongestOther || l.target === strongestOther) &&
          l.source !== YOU &&
          l.target !== YOU,
      ).length
    : 0;
  return (
    <Card className="p-4">
      <SectionLabel
        right={<span className="num text-[11px] text-ink-3">{links.length}</span>}
      >
        {nodeId === YOU ? "Your connections" : `${nameOf(nodeId)}'s connections`}
      </SectionLabel>
      {links.length === 0 ? (
        <p className="text-[12.5px] text-ink-3">No connections in this view yet.</p>
      ) : (
        <ul className="flex max-h-[260px] flex-col gap-2.5 overflow-y-auto pr-1">
          {links.map((l) => (
            <ConnectionRow
              key={l.id}
              link={l}
              nodeId={nodeId}
              nameOf={nameOf}
              onPick={onPick}
            />
          ))}
        </ul>
      )}
      {strongestOther && (
        <p className="mt-3 border-t border-hairline pt-3 text-[12px] leading-snug text-ink-3">
          Strongest tie: {nameOf(strongestOther)}
          {strongest!.count > 0 ? `, ${strongest!.count} call${strongest!.count === 1 ? "" : "s"}` : ""}.
          {theirLinks > 0
            ? ` They link you to ${theirLinks} other ${theirLinks === 1 ? "person" : "people"}.`
            : ""}
        </p>
      )}
    </Card>
  );
};

const ConnectionRow = ({
  link,
  nodeId,
  nameOf,
  onPick,
}: {
  link: GraphLink;
  nodeId: string;
  nameOf: (id: string) => string;
  onPick: (id: string) => void;
}) => {
  const other = link.source === nodeId ? link.target : link.source;
  return (
    <li className="text-[12.5px]">
      <button
        type="button"
        onClick={() => onPick(other)}
        className="text-left font-medium text-ink hover:underline"
      >
        {edgeSentence(link, nameOf)}
      </button>
      <div className="mt-1 flex items-center justify-between gap-2">
        <StrengthBar strength={link.strength} />
        <SourceLink meetingId={link.meetingId} meetingTitle="Source call" />
      </div>
      {link.evidence && (
        <p className="mt-1 line-clamp-2 text-[12px] italic text-ink-3">
          "{link.evidence}"
        </p>
      )}
    </li>
  );
};

const IntroChainPanel = ({
  nodes,
  targetId,
  path,
  nameOf,
  onTarget,
}: {
  nodes: GraphNode[];
  targetId: string | null;
  path: IntroPath | null;
  nameOf: (id: string) => string;
  onTarget: (id: string | null) => void;
}) => {
  const people = nodes
    .filter((n) => n.kind === "contact")
    .sort((a, b) => a.label.localeCompare(b.label));
  return (
    <Card className="p-4">
      <SectionLabel>Intro chain</SectionLabel>
      <div className="flex items-center gap-2">
        <Route className="size-4 shrink-0 text-ink-3" aria-hidden />
        <select
          aria-label="Who do you want to reach?"
          value={targetId ?? ""}
          onChange={(e) => onTarget(e.target.value || null)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 text-[16px] text-ink md:text-[13px]"
        >
          <option value="">Who do you want to reach?</option>
          {people.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label}
            </option>
          ))}
        </select>
        {targetId && (
          <button
            type="button"
            onClick={() => onTarget(null)}
            aria-label="Clear intro chain"
            className="grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {targetId && !path && (
        <p className="mt-3 text-[12.5px] text-ink-3">
          No warm path to {nameOf(targetId)} in this view yet.
        </p>
      )}
      {path && path.hops.length > 0 && (
        <div className="rise-in mt-3">
          <div className="text-[13px] font-semibold text-ink" data-testid="intro-path">
            {path.nodes.map(nameOf).join(" > ")}
          </div>
          <ol className="mt-2 flex flex-col gap-1.5">
            {path.hops.map((h) => (
              <li
                key={`${h.from}-${h.to}`}
                className="flex flex-col gap-0.5 text-[12px] text-ink-2"
              >
                <span>
                  {nameOf(h.from)} to {nameOf(h.to)}
                </span>
                <StrengthBar strength={h.strength} />
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[11.5px] text-ink-3">
            {path.hops.length === 1
              ? "You know them directly."
              : `Ask ${nameOf(path.nodes[1])} for the intro.`}
          </p>
        </div>
      )}
    </Card>
  );
};

const StrongestTies = ({
  graph,
  meetings,
  participants,
  onPick,
}: {
  graph: GraphData;
  meetings: MeetingListItem[];
  participants: MeetingParticipant[];
  onPick: (id: string) => void;
}) => {
  const ties = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const thisMonth = new Set(
      meetings
        .filter(
          (m) =>
            !m.is_private &&
            m.started_at &&
            new Date(m.started_at).getTime() >= monthStart &&
            new Date(m.started_at).getTime() <= now.getTime(),
        )
        .map((m) => String(m.id)),
    );
    const counts = new Map<string, number>();
    for (const p of participants)
      if (p.contact_id != null && thisMonth.has(String(p.meeting_id))) {
        const id = contactNodeId(p.contact_id);
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    const youStrength = new Map<string, number>();
    for (const l of graph.links)
      if (l.source === YOU) youStrength.set(l.target, Math.max(l.strength, youStrength.get(l.target) ?? 0));
    const names = new Map(graph.nodes.map((n) => [n.id, n.label]));
    return [...counts.entries()]
      .filter(([id]) => names.has(id))
      .map(([id, calls]) => ({
        id,
        name: names.get(id)!,
        calls,
        strength: youStrength.get(id) ?? Math.min(1, 0.3 + calls * 0.15),
      }))
      .sort((a, b) => b.calls - a.calls || b.strength - a.strength)
      .slice(0, 5);
  }, [graph, meetings, participants]);
  return (
    <Card className="p-4">
      <SectionLabel>Strongest ties this month</SectionLabel>
      {ties.length === 0 ? (
        <p className="text-[12.5px] text-ink-3">No calls with people this month yet.</p>
      ) : (
        <ul className="flex flex-col">
          {ties.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t.id)}
                className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-1 text-left hover:bg-hover"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13px] text-ink">{t.name}</span>
                  <span className="num block text-[11px] text-ink-3">
                    {t.calls} call{t.calls === 1 ? "" : "s"} this month
                  </span>
                </span>
                <StrengthBar strength={t.strength} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
