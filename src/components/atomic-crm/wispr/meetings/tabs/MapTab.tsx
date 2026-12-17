// Map (PRD 7.5.5): the call as a mind map in React Flow with elkjs auto layout. Drag, rename on
// double click, add nodes, save to `mindmaps`, or open the same map in tldraw.
import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { ExternalLink, LayoutGrid, Plus, Save } from "lucide-react";
import { useCreate, useGetList, useGetOne, useNotify, useUpdate } from "ra-core";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";

import type { Company } from "../../../types";
import { callAi } from "../../ai/aiClient";
import type { Meeting, Mindmap, MindmapGraph, MindmapNodeKind } from "../../types";
import { buildMindmap } from "../map/buildMindmap";
import { layoutColumns, MAP_COLORS, MAP_EDGE, MAP_FONT, MAP_LINE, wrapText } from "../mindmapStyle";
import { Btn, NativeSelect } from "../parts";
import type { MeetingData } from "../useMeetingData";

type MindData = { label: string; kind: MindmapNodeKind; hub: boolean; depth: number; w: number; h: number; compact: boolean };
type MindNode = Node<MindData, "mind">;

const KIND_LABEL: Record<MindmapNodeKind, string> = {
  core: "Centre",
  client: "Client",
  scope: "Scope",
  decision: "Decision",
  data: "Data and constraints",
  promise: "Promise",
  hesitation: "Hesitation",
  upsell: "Upsell",
  next: "Next step",
};

const kindColor = (kind: MindmapNodeKind) => MAP_COLORS[kind] ?? "#555";

const RenameContext = createContext<(id: string, label: string) => void>(() => {});

// Same boxes as the clean client map: rounded, a filled centre, tinted branch headings, white items.
const MindNodeView = ({ id, data, selected }: NodeProps<MindNode>) => {
  const rename = useContext(RenameContext);
  const [editing, setEditing] = useState(false);
  const c = kindColor(data.kind);
  const core = data.kind === "core";
  const lines = wrapText(data.label, data.depth === 0 ? 22 : data.depth === 1 ? 18 : 40);
  const h = Math.max(data.h, lines.length * MAP_LINE + 14);
  return (
    <div
      onDoubleClick={() => setEditing(true)}
      className={cn("flex items-center justify-center text-center", selected && "ring-2 ring-accent-ink/40")}
      style={{
        width: data.w,
        minHeight: h,
        borderRadius: 9,
        border: `${data.hub || core ? 1.6 : 1.1}px ${data.kind === "next" && !data.hub ? "dashed" : "solid"} ${c}`,
        background: core ? c : data.hub ? `${c}14` : "#fff",
        color: core ? "#fff" : data.hub ? c : "#1a1a1a",
        fontSize: MAP_FONT,
        lineHeight: `${MAP_LINE}px`,
        fontWeight: data.hub || core ? 600 : 400,
        padding: "6px 8px",
      }}
      title="Double click to rename"
    >
      {!core && <Handle type="target" position={Position.Left} className="!size-1 !border-0 !bg-transparent" />}
      {editing ? (
        <input
          autoFocus
          defaultValue={data.label}
          className="nodrag w-full bg-transparent text-center text-inherit outline-none"
          style={{ fontSize: MAP_FONT }}
          onBlur={(e) => {
            setEditing(false);
            if (e.target.value.trim()) rename(id, e.target.value.trim());
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <span>
          {lines.map((l, i) => (
            <span key={i} className="block">
              {l}
            </span>
          ))}
        </span>
      )}
      <Handle
        id="s"
        type="source"
        position={data.compact ? Position.Left : Position.Right}
        className="!size-1 !border-0 !bg-transparent"
      />
    </div>
  );
};

const nodeTypes = { mind: MindNodeView };

export const MapTab = ({ meeting, data }: { meeting: Meeting; data: MeetingData }) => {
  const { data: rows, isPending, refetch } = useGetList<Mindmap>("mindmaps", {
    pagination: { page: 1, perPage: 1 },
    filter: { meeting_id: meeting.id },
  });
  const { data: company } = useGetOne<Company>(
    "companies",
    { id: meeting.company_id! },
    { enabled: meeting.company_id != null },
  );
  const row = rows?.[0];

  const built = useMemo(
    () =>
      buildMindmap({
        title: meeting.title,
        client: company?.name,
        participants: data.participants.map((p) => ({ name: p.display_name, role: p.role })),
        topics: (meeting.summary_en?.topics ?? []).map((t) => t.title),
        decisions: data.decisions.map((d) => d.text),
        promises: data.tasks.map((t) => ({ text: t.text, direction: t.direction })),
        hesitations: [
          ...(data.scorecard?.hesitations ?? []),
          ...data.moments
            .filter((m) => m.kind === "hesitation" || m.kind === "objection")
            .map((m) => m.note ?? ""),
        ],
        upsell: data.upsell.map((u) => u.title),
        nextSteps: data.scorecard?.next_step_date
          ? [`Next step on ${data.scorecard.next_step_date}`]
          : [],
      }),
    [meeting, company?.name, data],
  );

  if (isPending || data.isPending) return <div className="h-[560px] rounded-[14px] bg-hover" />;
  return (
    <MindmapEditor
      key={row ? `row-${row.id}` : `built-${built.nodes.length}`}
      meeting={meeting}
      graph={row?.graph ?? built}
      row={row}
      onSaved={refetch}
      rebuild={() => built}
    />
  );
};

const makeEdge = (source: string, target: string, compact: boolean, id?: string): Edge => ({
  id: id ?? `${source}-${target}`,
  source,
  target,
  sourceHandle: "s",
  type: compact ? "smoothstep" : "default",
  style: { stroke: MAP_EDGE, strokeWidth: 1.4 },
});

/** Boxes and edges for a graph. Saved positions are only trusted when they came from the column layout. */
const toFlow = (graph: MindmapGraph, compact: boolean): { nodes: MindNode[]; edges: Edge[]; height: number } => {
  const lay = layoutColumns(graph, compact);
  const box = new Map(lay.boxes.map((b) => [b.id, b]));
  const saved = !compact && graph.layout === "cols" && graph.nodes.every((n) => n.x != null && n.y != null);
  const hubs = new Set(graph.edges.filter((e) => e.from === "core").map((e) => e.to));
  return {
    height: lay.height,
    nodes: graph.nodes.map((n) => {
      const b = box.get(n.id);
      return {
        id: n.id,
        type: "mind",
        position: saved ? { x: n.x!, y: n.y! } : { x: b?.x ?? 0, y: b?.y ?? 0 },
        data: { label: n.label, kind: n.kind, hub: hubs.has(n.id), depth: b?.depth ?? 2, w: b?.w ?? 300, h: b?.h ?? 36, compact },
      };
    }),
    edges: graph.edges.map((e, i) => makeEdge(e.from, e.to, compact, e.id ?? `e${i}-${e.from}-${e.to}`)),
  };
};

const MindmapEditor = ({
  meeting,
  graph,
  row,
  onSaved,
  rebuild,
}: {
  meeting: Meeting;
  graph: MindmapGraph;
  row: Mindmap | undefined;
  onSaved: () => void;
  rebuild: () => MindmapGraph;
}) => {
  const notify = useNotify();
  const [create] = useCreate();
  const [update] = useUpdate();
  const [nodes, setNodes, onNodesChange] = useNodesState<MindNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [newKind, setNewKind] = useState<MindmapNodeKind>("promise");
  const [tldrawUrl, setTldrawUrl] = useState(row?.tldraw_board_url ?? null);
  const [busy, setBusy] = useState(false);
  const compact = useIsMobile();
  const [mapHeight, setMapHeight] = useState(0);

  const apply = (g: MindmapGraph) => {
    const flow = toFlow(g, compact);
    setNodes(flow.nodes);
    setEdges(flow.edges);
    setMapHeight(flow.height);
    setReady(true);
  };

  useEffect(() => {
    apply(graph);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact]);

  const rename = (id: string, label: string) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, label } } : n)));
    setDirty(true);
  };

  const currentGraph = (): MindmapGraph => ({
    ...(compact ? {} : { layout: "cols" as const }),
    nodes: nodes.map((n) => ({
      id: n.id,
      label: n.data.label,
      kind: n.data.kind,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
    })),
    edges: edges.map((e) => ({ id: e.id, from: e.source, to: e.target })),
  });

  const addNode = () => {
    const selected = nodes.find((n) => n.selected);
    // attach to the selected node, or to the hub of that kind, or to the centre
    const hub = nodes.find((n) => n.data.hub && n.data.kind === newKind);
    const parent = selected ?? hub ?? nodes.find((n) => n.id === "core");
    if (!parent) return;
    const id = `n${Date.now().toString(36)}`;
    const siblings = edges.filter((e) => e.source === parent.id).length;
    const depth = parent.data.depth + 1;
    const dx = compact ? 28 : parent.data.w + 50;
    setNodes((ns) => [
      ...ns.map((n) => ({ ...n, selected: false })),
      {
        id,
        type: "mind",
        selected: true,
        position: {
          x: parent.position.x + dx,
          y: parent.position.y + (compact ? (siblings + 1) * 50 : siblings * 46 - 20),
        },
        data: {
          label: `New ${KIND_LABEL[newKind].toLowerCase()}`,
          kind: newKind,
          hub: false,
          depth,
          w: compact ? 312 : 300,
          h: 36,
          compact,
        },
      },
    ]);
    setEdges((es) => [...es, makeEdge(parent.id, id, compact)]);
    setDirty(true);
  };

  const save = () => {
    const g = currentGraph();
    const done = {
      onSuccess: () => {
        notify("Map saved", { type: "info" });
        setDirty(false);
        onSaved();
      },
      onError: (e: unknown) => notify((e as Error).message, { type: "error" }),
    };
    const payload = { meeting_id: meeting.id, graph: g, updated_at: new Date().toISOString() };
    if (row) update("mindmaps", { id: row.id, data: payload, previousData: row }, done);
    else create("mindmaps", { data: payload }, done);
  };

  const relayout = () => {
    const g = currentGraph();
    apply({ edges: g.edges, nodes: g.nodes.map(({ x: _x, y: _y, ...n }) => n) });
    setDirty(true);
  };

  const openTldraw = async () => {
    setBusy(true);
    try {
      const res = await callAi({ action: "open_in_tldraw", meeting_id: meeting.id });
      if (res?.board_url) {
        setTldrawUrl(res.board_url);
        window.open(res.board_url, "_blank", "noopener");
      } else {
        notify("Drawing the map in tldraw. Keep the board tab open.", { type: "info" });
      }
    } catch (e) {
      notify(`Could not open tldraw: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] text-ink-3">
          {row ? "Saved map." : "Built from this call's decisions, promises, hesitations and upsell."} Drag to
          move, double click to rename, Backspace to delete.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as MindmapNodeKind)}
            aria-label="Kind of node to add"
          >
            {(Object.keys(KIND_LABEL) as MindmapNodeKind[])
              .filter((k) => k !== "core")
              .map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
          </NativeSelect>
          <Btn onClick={addNode}>
            <Plus /> Add node
          </Btn>
          <Btn variant="quiet" onClick={relayout} title="Tidy the layout">
            <LayoutGrid /> Tidy
          </Btn>
          {!row && (
            <Btn variant="quiet" onClick={() => apply(rebuild())}>
              Rebuild
            </Btn>
          )}
          <Btn onClick={openTldraw} disabled={busy}>
            <ExternalLink /> {busy ? "Opening" : "Open in tldraw"}
          </Btn>
          <Btn variant="primary" onClick={save} disabled={!dirty && !!row}>
            <Save /> Save
          </Btn>
        </div>
      </div>
      {tldrawUrl && (
        <a href={tldrawUrl} target="_blank" rel="noreferrer" className="text-[12px] text-accent-ink">
          tldraw board
        </a>
      )}
      <div
        className="h-[600px] overflow-hidden rounded-[14px] border border-hairline bg-white"
        style={mapHeight ? { height: Math.min(Math.max(mapHeight + 56, 420), 1500) } : undefined}
      >
        <RenameContext.Provider value={rename}>
          {ready && (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={(c) => {
                onNodesChange(c);
                if (c.getByType("position").length || c.getByType("remove").length) setDirty(true);
              }}
              onEdgesChange={(c) => {
                onEdgesChange(c);
                if (c.getByType("remove").length) setDirty(true);
              }}
              onConnect={(c) => {
                setEdges((es) => [...es, makeEdge(c.source, c.target, compact)]);
                setDirty(true);
              }}
              fitView
              fitViewOptions={{ padding: compact ? 0.04 : 0.08, maxZoom: 1.1 }}
              minZoom={0.2}
              preventScrolling={false}
              zoomOnScroll={false}
              panOnDrag={!compact}
              zoomOnPinch={!compact}
              proOptions={{ hideAttribution: true }}
              zoomOnDoubleClick={false}
            >
              <Background gap={24} size={1} color="#efefef" />
              <Controls showInteractive={false} />
            </ReactFlow>
          )}
        </RenameContext.Provider>
      </div>
      <ul className="flex flex-wrap gap-3 text-[11.5px] text-ink-3">
        {(["client", "scope", "decision", "promise", "hesitation", "upsell", "next"] as MindmapNodeKind[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span
              className="inline-block size-2.5 rounded-[3px]"
              style={{ border: `1.4px ${k === "next" ? "dashed" : "solid"} ${kindColor(k)}`, background: `${kindColor(k)}14` }}
            />
            {KIND_LABEL[k]}
          </li>
        ))}
      </ul>
    </div>
  );
};
