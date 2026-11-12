import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

// A small left-to-right layered graph in SVG: columns are given or follow the
// longest path from the sources; empty columns are dropped. Nodes are flat
// cards with a kind bar and a small-caps tag, in the platform's neutral style.
// Used for a capability's neighbourhood in the method graph and for a study's plan.
// The graph fits its panel: cards narrow (labels clip sooner) and gaps tighten,
// then the drawing scales down to 80%, and only past that does it scroll.
// Moving between graphs is animated: a card present in both glides to its new place
// (a clicked neighbour slides into the centre), links reshape with it, cards that
// leave fade out where they were, and new cards fade in.

export type GraphNodeKind = 'data' | 'transform' | 'method' | 'focus' | 'check' | 'output' | 'hole';
/** A step's state in a run, drawn as a line at the foot of its card. */
export type StateTone = 'running' | 'good' | 'reused' | 'bad' | 'warn' | 'muted';
export type GraphNodeState = { label: string; tone: StateTone };
export type GraphNode = { id: string; label: string; sub?: string; kind: GraphNodeKind; column?: number; title?: string; tag?: string; state?: GraphNodeState };
export type GraphEdge = { from: string; to: string; dashed?: boolean };

const W = 208;
const W_MIN = 132;
const GAP_X_MIN = 24;
const SCALE_MIN = 0.8;
const H_BASE = 54;
// Cards with a state line, when any node of the graph has a state.
const H_STATE = 68;
const GAP_X = 48;
const GAP_Y = 12;
const PAD = 16;
const HEAD = 26;

// Kind bar colour; the card itself stays neutral.
const BAR: Record<GraphNodeKind, string> = {
  data: 'fill-primary',
  transform: 'fill-muted-foreground/40',
  method: 'fill-foreground/75',
  focus: 'fill-primary',
  check: 'fill-amber-500',
  output: 'fill-teal-600 dark:fill-teal-400',
  hole: 'fill-rose-500',
};

const TAG: Record<GraphNodeKind, string> = {
  data: 'Dataset', transform: 'Shared transform', method: 'Method', focus: 'Capability',
  check: 'Assumption check', output: 'Downstream use', hole: 'Missing',
};

// State dot (SVG) and the same colour for HTML dots beside the graph.
export const STATE_FILL: Record<StateTone, string> = {
  running: 'fill-sky-600 dark:fill-sky-400', good: 'fill-emerald-600 dark:fill-emerald-400', reused: 'fill-teal-600 dark:fill-teal-400',
  bad: 'fill-red-600 dark:fill-red-400', warn: 'fill-amber-500 dark:fill-amber-400', muted: 'fill-muted-foreground/60',
};
export const STATE_BG: Record<StateTone, string> = {
  running: 'bg-sky-600 dark:bg-sky-400', good: 'bg-emerald-600 dark:bg-emerald-400', reused: 'bg-teal-600 dark:bg-teal-400',
  bad: 'bg-red-600 dark:bg-red-400', warn: 'bg-amber-500 dark:bg-amber-400', muted: 'bg-muted-foreground/60',
};
const STATE_STROKE: Partial<Record<StateTone, string>> = { running: 'stroke-sky-500', bad: 'stroke-red-500' };

export const LEGEND: { kind: GraphNodeKind; label: string }[] = [
  { kind: 'data', label: 'Dataset' },
  { kind: 'transform', label: 'Shared transform' },
  { kind: 'method', label: 'Method step' },
  { kind: 'check', label: 'Assumption check' },
  { kind: 'output', label: 'Downstream use' },
  { kind: 'hole', label: 'Missing' },
];

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const MOVE_MS = 560;
const MOTION_CSS = `
.lg-node{transition:transform ${MOVE_MS}ms cubic-bezier(.22,.8,.24,1)}
.lg-edge{transition:d ${MOVE_MS}ms cubic-bezier(.22,.8,.24,1)}
.lg-enter{animation:lg-in 420ms ease-out 180ms both}
.lg-leave{animation:lg-out 280ms ease-in both;pointer-events:none}
.lg-pulse{animation:lg-pulse 950ms ease-out both}
@keyframes lg-in{from{opacity:0}to{opacity:1}}
@keyframes lg-out{from{opacity:1}to{opacity:0}}
@keyframes lg-pulse{from{opacity:.85;stroke-width:1.5}to{opacity:0;stroke-width:9}}
@media (prefers-reduced-motion:reduce){.lg-node,.lg-edge{transition:none}.lg-enter,.lg-leave,.lg-pulse{animation:none}}
`;
type Pt = { x: number; y: number };
const edgePath = (a: Pt, b: Pt, w: number, h: number) => {
  const x1 = a.x + w, y1 = a.y + h / 2, x2 = b.x - 1, y2 = b.y + h / 2;
  const mx = x1 + (x2 - x1) / 2;
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
};
type Ghost = { node: GraphNode; p: Pt; w: number; h: number };
const focusOf = (nodes: GraphNode[]) => nodes.find((n) => n.kind === 'focus')?.id ?? nodes.find((n) => n.kind === 'hole' && n.column === 2)?.id ?? null;

export default function LayeredGraph({ nodes, edges, onNodeClick, maxHeight = 520, columnLabels, selected, fit: fitAll = false }: {
  nodes: GraphNode[]; edges: GraphEdge[]; onNodeClick?: (id: string) => void; maxHeight?: number;
  /** Scale the whole graph down to the width and maxHeight instead of scrolling. */
  fit?: boolean;
  /** Header per original column index, drawn above the column. */
  columnLabels?: Record<number, string>;
  /** A node drawn as chosen, with its edges lit. */
  selected?: string | null;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    const es = edges.filter((e) => ids.has(e.from) && ids.has(e.to));
    const col = new Map<string, number>();
    for (const n of nodes) if (n.column != null) col.set(n.id, n.column);
    // Longest path from sources for nodes without a fixed column.
    const preds = new Map<string, string[]>();
    for (const e of es) preds.set(e.to, [...(preds.get(e.to) || []), e.from]);
    const depth = (id: string, seen = new Set<string>()): number => {
      if (col.has(id)) return col.get(id)!;
      if (seen.has(id)) return 0;
      seen.add(id);
      const d = Math.max(-1, ...(preds.get(id) || []).map((p) => depth(p, seen))) + 1;
      col.set(id, d);
      return d;
    };
    nodes.forEach((n) => depth(n.id));
    const used = [...new Set(nodes.map((n) => col.get(n.id)!))].sort((a, b) => a - b);
    const columns = used.map((c) => nodes.filter((n) => col.get(n.id) === c).map((n) => n.id));
    // Card width and gap for the available width.
    const k = columns.length;
    const H = nodes.some((n) => n.state) ? H_STATE : H_BASE;
    const fit = (gap: number) => (avail ? Math.floor((avail - 2 * PAD - (k - 1) * gap) / k) : W);
    let gap = GAP_X;
    let w = fit(gap);
    if (w < 170 && k > 1) { gap = GAP_X_MIN; w = fit(gap); }
    w = Math.max(W_MIN, Math.min(W, w));
    const head = columnLabels && used.some((c) => columnLabels[c]) ? HEAD : 0;
    const tallest = Math.max(1, ...columns.map((c) => c.length));
    const body = tallest * H + (tallest - 1) * GAP_Y;
    const pos = new Map<string, Pt>();
    columns.forEach((c, i) => {
      const top = PAD + head + (body - (c.length * H + (c.length - 1) * GAP_Y)) / 2;
      c.forEach((id, j) => pos.set(id, { x: PAD + i * (w + gap), y: top + j * (H + GAP_Y) }));
    });
    const heads = used.map((c, i) => ({ x: PAD + i * (w + gap), label: columnLabels?.[c] }));
    const width = PAD * 2 + k * w + (k - 1) * gap;
    const fullH = PAD * 2 + head + body;
    const scale = fitAll ? (avail ? Math.min(1, avail / width, maxHeight / fullH) : 1)
      : avail && width > avail ? Math.max(SCALE_MIN, avail / width) : 1;
    return { pos, es, heads, head, w, h: H, width, height: fullH, scale };
  }, [nodes, edges, columnLabels, avail, fitAll, maxHeight]);

  // The previous graph: its cards decide what is new (fades in), what left (fades out where it
  // was), and whether the focus changed (a pulse once the new focus has arrived). Computed when
  // the nodes change, so later renders (hover, the ghosts clearing) keep the same answer.
  const before = useRef<{ ids: Set<string>; nodes: GraphNode[]; pos: Map<string, Pt>; w: number; h: number; focus: string | null } | null>(null);
  const focusId = focusOf(nodes);
  const change = useMemo(() => {
    const b = before.current;
    if (!b) return { entering: new Set<string>(), pulse: null as string | null, gone: [] as Ghost[] };
    const now = new Set(nodes.map((n) => n.id));
    return {
      entering: new Set(nodes.filter((n) => !b.ids.has(n.id)).map((n) => n.id)),
      pulse: b.focus !== focusId ? focusId : null,
      gone: b.nodes.filter((n) => !now.has(n.id) && b.pos.has(n.id)).map((n) => ({ node: n, p: b.pos.get(n.id)!, w: b.w, h: b.h })),
    };
  }, [nodes]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  useEffect(() => {
    setGhosts(change.gone);
    const t = change.gone.length ? setTimeout(() => setGhosts([]), 320) : null;
    return () => { if (t) clearTimeout(t); };
  }, [change]);
  useEffect(() => {
    before.current = { ids: new Set(nodes.map((n) => n.id)), nodes, pos: layout.pos, w: layout.w, h: layout.h, focus: focusId };
  }, [nodes, layout, focusId]);

  if (!nodes.length) return null;
  const lit = (e: GraphEdge) => [hover, selected].some((id) => id != null && (e.from === id || e.to === id));
  const card = (n: GraphNode, w: number, h: number) => {
    const focus = n.kind === 'focus' || n.id === selected;
    const dashed = n.kind === 'check' || n.kind === 'hole';
    const stateStroke = n.state && STATE_STROKE[n.state.tone];
    return (
      <>
        <title>{n.title || [n.label, n.sub].filter(Boolean).join('\n')}</title>
        <rect width={w} height={h} rx={2}
          className={`${focus ? 'fill-accent stroke-primary' : 'fill-background'} ${!focus && hover === n.id ? 'stroke-foreground/60' : !focus ? stateStroke || 'stroke-border' : ''}`}
          strokeWidth={focus || stateStroke ? 1.5 : 1} strokeDasharray={dashed ? '3 2' : undefined} />
        <rect width={3} height={h} rx={1} className={BAR[n.kind]} />
        <text x={12} y={15} className="hc-caps fill-muted-foreground text-[9.5px] font-semibold">{n.tag || TAG[n.kind]}</text>
        <text x={12} y={31} className="fill-foreground text-[12px] font-medium">{clip(n.label, Math.floor((w - 16) / 6.4))}</text>
        {n.sub && <text x={12} y={45} className="fill-muted-foreground font-mono text-[9.5px]">{clip(n.sub, Math.floor((w - 16) / 5.5))}</text>}
        {n.state && (
          <g>
            <circle cx={15} cy={58} r={3.5} className={`${STATE_FILL[n.state.tone]} ${n.state.tone === 'running' ? 'animate-pulse' : ''}`} />
            <text x={23} y={61} className="fill-foreground text-[10px] font-medium">{clip(n.state.label, Math.floor((w - 28) / 5.6))}</text>
          </g>
        )}
      </>
    );
  };
  const at = (p: Pt): CSSProperties => ({ transform: `translate(${p.x}px, ${p.y}px)` });
  const height = Math.max(layout.height, ...ghosts.map((g) => g.p.y + g.h + PAD));
  return (
    <div ref={box} className={`${fitAll ? 'overflow-hidden' : 'overflow-auto'} rounded-sm border border-border bg-muted/20`} style={{ maxHeight }}>
      <svg width={layout.width * layout.scale} height={height * layout.scale} viewBox={`0 0 ${layout.width} ${height}`} role="img" aria-label="Graph of data and methods" className="block">
        <style>{MOTION_CSS}</style>
        <defs>
          <marker id="lg-arrow" viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0 L6,3 L0,6 z" className="fill-muted-foreground/70" />
          </marker>
        </defs>
        {layout.head > 0 && layout.heads.map((h, i) => h.label && (
          <g key={i}>
            <text x={h.x} y={PAD + 10} className="hc-caps fill-muted-foreground text-[10.5px] font-semibold">{h.label}</text>
            <line x1={h.x} x2={h.x + layout.w} y1={PAD + 16} y2={PAD + 16} className="stroke-border" strokeWidth={1} />
          </g>
        ))}
        {layout.es.map((e) => {
          const d = edgePath(layout.pos.get(e.from)!, layout.pos.get(e.to)!, layout.w, layout.h);
          const on = lit(e);
          const entering = change.entering.has(e.from) || change.entering.has(e.to);
          // the path is also the CSS d property, so a kept link reshapes instead of jumping
          return (
            <path key={`${e.from}>${e.to}`} d={d} style={{ d: `path("${d}")` } as CSSProperties}
              className={`lg-edge fill-none ${entering ? 'lg-enter' : ''} ${on ? 'stroke-primary' : 'stroke-muted-foreground/45'}`} strokeWidth={on ? 1.5 : 1}
              strokeDasharray={e.dashed ? '3 3' : undefined} markerEnd="url(#lg-arrow)" />
          );
        })}
        {ghosts.map((g) => (
          <g key={`ghost:${g.node.id}`} style={at(g.p)} className="lg-leave">{card(g.node, g.w, g.h)}</g>
        ))}
        {nodes.map((n) => {
          const p = layout.pos.get(n.id);
          if (!p) return null;
          return (
            <g key={n.id} style={at(p)} onClick={onNodeClick ? () => onNodeClick(n.id) : undefined}
              onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
              className={`lg-node ${change.entering.has(n.id) ? 'lg-enter' : ''} ${onNodeClick ? 'cursor-pointer' : ''}`}>
              {card(n, layout.w, layout.h)}
              {change.pulse === n.id && (
                <rect key={`pulse:${n.id}`} width={layout.w} height={layout.h} rx={2} className="lg-pulse fill-none stroke-primary"
                  style={{ animationDelay: `${MOVE_MS - 120}ms` }} />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function GraphLegend({ kinds, labels = {} }: { kinds?: GraphNodeKind[]; labels?: Partial<Record<GraphNodeKind, string>> }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      {LEGEND.filter((l) => !kinds || kinds.includes(l.kind)).map((l) => (
        <span key={l.kind} className="flex items-center gap-1.5">
          <svg width="12" height="12"><rect x="0.5" y="0.5" width="11" height="11" rx="1" className="fill-background stroke-border" />
            <rect x="0.5" y="0.5" width="3" height="11" className={BAR[l.kind]} /></svg>
          {labels[l.kind] || l.label}
        </span>
      ))}
    </div>
  );
}
