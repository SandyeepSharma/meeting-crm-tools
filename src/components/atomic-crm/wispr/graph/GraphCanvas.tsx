// Force-directed people graph on a canvas (react-force-graph-2d). Calm colours read from
// the theme tokens, so it follows dark mode. Gentle settle, a one-time pulse on new nodes.
import { useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-2d";

import { linkEnds, YOU, type GraphData, type GraphLink, type GraphNode } from "./graphModel";

type Palette = {
  ink: string;
  ink2: string;
  ink3: string;
  accent: string;
  red: string;
  good: string;
  warn: string;
  border: string;
  hairline: string;
  surface: string;
  dark: boolean;
};

const readPalette = (): Palette => {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) =>
    s.getPropertyValue(name).trim() || fallback;
  return {
    ink: v("--ink", "rgb(27 27 31)"),
    ink2: v("--ink-2", "rgb(69 69 76)"),
    ink3: v("--ink-3", "rgb(94 94 102)"),
    accent: v("--accent-ink", "#334155"),
    red: v("--brand-red", "#b03a2a"),
    good: v("--good", "#3f7f5a"),
    warn: v("--warn", "#b7791f"),
    border: v("--border", "rgb(228 228 231)"),
    hairline: v("--hairline", "rgb(236 236 238)"),
    surface: v("--surface", "#ffffff"),
    dark: document.documentElement.classList.contains("dark"),
  };
};

/** Re-reads the theme tokens when the light/dark class on <html> changes. */
const usePalette = () => {
  const [p, setP] = useState<Palette>(() => readPalette());
  useEffect(() => {
    const mo = new MutationObserver(() => setP(readPalette()));
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => mo.disconnect();
  }, []);
  return p;
};

const statusColor = (p: Palette, status: string | null) =>
  status === "hot"
    ? p.red
    : status === "warm"
      ? p.warn
      : status === "in-contract"
        ? p.good
        : p.ink3;

const PULSE_MS = 2200;

type FNode = NodeObject<GraphNode>;
type FLink = LinkObject<GraphNode, GraphLink>;

export const GraphCanvas = ({
  data,
  selectedId,
  pathNodes,
  focusId,
  focusNonce,
  newIds,
  onNodeClick,
  onBackgroundClick,
}: {
  data: GraphData;
  selectedId: string | null;
  /** Ordered node ids of the highlighted intro chain, if any. */
  pathNodes: string[] | null;
  focusId: string | null;
  /** Bump to re-centre on the same node. */
  focusNonce?: number;
  newIds: Set<string>;
  onNodeClick: (node: GraphNode) => void;
  onBackgroundClick: () => void;
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<ForceGraphMethods<FNode, FLink> | undefined>(undefined);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const palette = usePalette();
  const big = data.nodes.length > 300;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setSize({
        w: Math.round(e.contentRect.width),
        h: Math.round(e.contentRect.height),
      }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep positions when filters change so the graph does not jump.
  const posRef = useRef(new Map<string, { x: number; y: number }>());
  const graphData = useMemo(() => {
    const nodes: FNode[] = data.nodes.map((n) => {
      const prev = posRef.current.get(n.id);
      const copy: FNode = { ...n };
      if (prev) {
        copy.x = prev.x;
        copy.y = prev.y;
      }
      if (n.id === YOU) {
        copy.fx = 0;
        copy.fy = 0;
      }
      return copy;
    });
    const links: FLink[] = data.links.map((l) => ({ ...l }));
    return { nodes, links };
  }, [data]);

  useEffect(() => {
    const save = () => {
      for (const n of graphData.nodes)
        if (n.x != null && n.y != null) posRef.current.set(n.id, { x: n.x, y: n.y });
    };
    const id = setInterval(save, 1000);
    return () => {
      save();
      clearInterval(id);
    };
  }, [graphData]);

  // Forces: stronger ties sit closer. Gentle decay so it settles calmly.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const link = fg.d3Force("link") as any;
    link?.distance((l: FLink) =>
      l.kind === "works_at" ? 30 : 55 + (1 - (l.strength ?? 0.5)) * 90,
    );
    link?.strength((l: FLink) => 0.15 + (l.strength ?? 0.5) * 0.5);
    const charge = fg.d3Force("charge") as any;
    charge?.strength(big ? -28 : -240);
    charge?.distanceMax?.(big ? 260 : 420);
    fg.d3ReheatSimulation();
  }, [graphData, big]);

  // Neighbours of the selected or hovered node.
  const neighbours = useMemo(() => {
    const focus = hoverId ?? selectedId;
    if (!focus) return null;
    const set = new Set<string>([focus]);
    for (const l of data.links) {
      if (l.source === focus) set.add(l.target);
      if (l.target === focus) set.add(l.source);
    }
    return set;
  }, [data.links, hoverId, selectedId]);

  const pathSet = useMemo(() => new Set(pathNodes ?? []), [pathNodes]);
  const pathPairs = useMemo(() => {
    const s = new Set<string>();
    (pathNodes ?? []).forEach((id, i, arr) => {
      if (i < arr.length - 1) {
        s.add(`${id}|${arr[i + 1]}`);
        s.add(`${arr[i + 1]}|${id}`);
      }
    });
    return s;
  }, [pathNodes]);
  const inPath = (l: FLink) => {
    const [a, b] = linkEnds(l);
    return pathPairs.has(`${a}|${b}`);
  };

  // One-time pulse on newly added nodes.
  const startRef = useRef(performance.now());
  const [pulsing, setPulsing] = useState(newIds.size > 0);
  useEffect(() => {
    if (!newIds.size) return;
    startRef.current = performance.now();
    setPulsing(true);
    const t = setTimeout(() => setPulsing(false), PULSE_MS + 200);
    return () => clearTimeout(t);
  }, [newIds]);

  // Centre on a node (search, ?focus=, intro target).
  const pendingFocus = useRef<string | null>(null);
  const centreOn = (id: string) => {
    const n = graphData.nodes.find((x) => x.id === id);
    const fg = fgRef.current;
    if (!n || !fg || n.x == null || n.y == null) return false;
    fg.centerAt(n.x, n.y, 700);
    fg.zoom(Math.max(fg.zoom(), 1.7), 700);
    return true;
  };
  // Last node the camera was asked to centre on; auto fits leave it alone.
  const focusedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId) return;
    pendingFocus.current = focusId;
    focusedRef.current = focusId;
    const t = setTimeout(() => {
      if (pendingFocus.current && centreOn(pendingFocus.current))
        pendingFocus.current = null;
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, focusNonce]);

  // Fit once early (while it settles) and again when it stops, unless the user took over.
  const fitted = useRef(false);
  const userMoved = useRef(false);
  // Frame the whole intro chain when one is shown.
  const pathKey = (pathNodes ?? []).join(">");
  useEffect(() => {
    if (!pathKey) return;
    const ids = new Set(pathKey.split(">"));
    const t = setTimeout(() => {
      const fg = fgRef.current;
      if (!fg) return;
      fg.zoomToFit(700, 90, (n) => ids.has(n.id));
      setTimeout(() => {
        if (fg.zoom() > 2) fg.zoom(2, 300);
      }, 720);
    }, 500);
    return () => clearTimeout(t);
  }, [pathKey]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!focusedRef.current && !pathKey && !userMoved.current)
        fgRef.current?.zoomToFit(600, 56);
    }, 1400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphData]);
  const onEngineStop = () => {
    if (pathKey) {
      fitted.current = true;
      return;
    }
    if (focusedRef.current) {
      // The simulation kept moving after the first centring: centre again once it rests.
      if (!userMoved.current && centreOn(focusedRef.current)) pendingFocus.current = null;
      fitted.current = true;
      return;
    }
    if (!fitted.current && !userMoved.current) {
      fitted.current = true;
      fgRef.current?.zoomToFit(500, 56);
    }
  };

  const dimmed = (id: string) =>
    pathNodes ? !pathSet.has(id) : neighbours ? !neighbours.has(id) : false;

  const drawNode = (node: FNode, ctx: CanvasRenderingContext2D, scale: number) => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const r = node.radius;
    const dim = dimmed(node.id);
    const isSel = node.id === selectedId;
    const onPath = pathSet.has(node.id);
    ctx.globalAlpha = dim ? 0.18 : 1;

    // pulse ring
    if (pulsing && newIds.has(node.id)) {
      const t = (performance.now() - startRef.current) / PULSE_MS;
      if (t < 1) {
        ctx.beginPath();
        ctx.arc(x, y, r + 2 + t * 14, 0, 2 * Math.PI);
        ctx.strokeStyle = palette.accent;
        ctx.globalAlpha = (1 - t) * 0.5 * (dim ? 0.3 : 1);
        ctx.lineWidth = 1.5 / scale;
        ctx.stroke();
        ctx.globalAlpha = dim ? 0.18 : 1;
      }
    }

    if (node.kind === "company") {
      const s = r * 1.7;
      ctx.fillStyle = palette.surface;
      ctx.strokeStyle = palette.ink3;
      ctx.lineWidth = 1.2 / scale;
      ctx.beginPath();
      ctx.rect(x - s / 2, y - s / 2, s, s);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      if (node.kind === "you") {
        ctx.fillStyle = palette.accent;
        ctx.fill();
      } else {
        const c = statusColor(palette, node.status);
        const cold = c === palette.ink3;
        ctx.fillStyle = cold ? palette.surface : c;
        ctx.fill();
        ctx.strokeStyle = cold ? palette.ink3 : c;
        ctx.lineWidth = (cold ? 1.2 : 0.8) / scale;
        ctx.stroke();
      }
    }
    if (isSel || onPath) {
      ctx.beginPath();
      ctx.arc(x, y, r + 3 / scale + 1.5, 0, 2 * Math.PI);
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2 / scale;
      ctx.stroke();
    }

    // Labels: big nodes always, small ones once zoomed in, plus hovered / selected / path.
    const showLabel =
      node.kind === "you" ||
      isSel ||
      onPath ||
      node.id === hoverId ||
      (!dim && neighbours != null) ||
      (!big && (r >= 7 || scale > 1.4)) ||
      (big && scale > 3);
    if (showLabel) {
      const fontSize = (node.kind === "you" || isSel ? 12 : 11) / scale;
      ctx.font = `${node.kind === "you" || isSel || onPath ? 600 : 400} ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const label = node.label.length > 26 ? `${node.label.slice(0, 25)}...` : node.label;
      const ty = y + (node.kind === "company" ? r * 0.85 : r) + 3 / scale;
      // halo for legibility on lines
      ctx.lineWidth = 3 / scale;
      ctx.strokeStyle = palette.surface;
      ctx.strokeText(label, x, ty);
      ctx.fillStyle = node.kind === "company" ? palette.ink3 : palette.ink;
      ctx.fillText(label, x, ty);
    }
    ctx.globalAlpha = 1;
  };

  const linkColor = (l: FLink) => {
    if (pathNodes) return inPath(l) ? palette.accent : palette.hairline;
    const [a, b] = linkEnds(l);
    const focus = hoverId ?? selectedId;
    if (focus && (a === focus || b === focus)) return palette.accent;
    if (focus) return palette.hairline;
    return l.kind === "works_at" ? palette.hairline : palette.border;
  };

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0"
      data-testid="graph-canvas"
      onWheel={() => (userMoved.current = true)}
      onPointerDown={() => (userMoved.current = true)}
    >
      {size.w > 0 && size.h > 0 && (
        <ForceGraph2D<GraphNode, GraphLink>
          ref={fgRef}
          width={size.w}
          height={size.h}
          graphData={graphData}
          nodeId="id"
          nodeRelSize={1}
          nodeVal={(n) => n.radius * n.radius}
          nodeLabel={() => ""}
          nodeCanvasObject={drawNode}
          nodePointerAreaPaint={(n, color, ctx) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(n.x ?? 0, n.y ?? 0, n.radius + 4, 0, 2 * Math.PI);
            ctx.fill();
          }}
          linkColor={linkColor}
          linkWidth={(l) =>
            (pathNodes && inPath(l) ? 2.5 : 0.4) + (l.strength ?? 0.5) * 2.2
          }
          linkLineDash={(l) => (l.kind === "works_at" ? [2, 3] : null)}
          linkDirectionalArrowLength={(l) => (l.directed ? 5 : 0)}
          linkDirectionalArrowRelPos={1}
          linkDirectionalArrowColor={linkColor}
          linkLabel={() => ""}
          d3AlphaDecay={0.028}
          d3VelocityDecay={0.38}
          warmupTicks={big ? 80 : 0}
          cooldownTime={big ? 4000 : 4500}
          autoPauseRedraw={!pulsing}
          enableNodeDrag={!big}
          onEngineStop={onEngineStop}
          onNodeHover={(n) => {
            setHoverId(n ? n.id : null);
            if (wrapRef.current)
              wrapRef.current.style.cursor = n ? "pointer" : "default";
          }}
          onNodeClick={(n) => onNodeClick(n)}
          onBackgroundClick={onBackgroundClick}

          minZoom={0.3}
          maxZoom={8}
        />
      )}
    </div>
  );
};
