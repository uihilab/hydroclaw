import { useLayoutEffect, useMemo, useRef, useState } from 'react';

// A small left-to-right layered graph in SVG: columns are given or follow the
// longest path from the sources; empty columns are dropped. Nodes are flat
// cards with a kind bar and a small-caps tag, in the platform's neutral style.
// Used for a capability's neighbourhood in the method graph and for a study's plan.
// The graph fits its panel: cards narrow (labels clip sooner) and gaps tighten,
// then the drawing scales down to 80%, and only past that does it scroll.

export type GraphNodeKind = 'data' | 'transform' | 'method' | 'focus' | 'check' | 'output' | 'hole';
export type GraphNode = { id: string; label: string; sub?: string; kind: GraphNodeKind; column?: number; title?: string; tag?: string };
export type GraphEdge = { from: string; to: string; dashed?: boolean };

const W = 208;
const W_MIN = 132;
const GAP_X_MIN = 24;
const SCALE_MIN = 0.8;
const H = 54;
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

export const LEGEND: { kind: GraphNodeKind; label: string }[] = [
  { kind: 'data', label: 'Dataset' },
  { kind: 'transform', label: 'Shared transform' },
  { kind: 'method', label: 'Method step' },
  { kind: 'check', label: 'Assumption check' },
  { kind: 'output', label: 'Downstream use' },
  { kind: 'hole', label: 'Missing' },
];

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export default function LayeredGraph({ nodes, edges, onNodeClick, maxHeight = 520, columnLabels }: {
  nodes: GraphNode[]; edges: GraphEdge[]; onNodeClick?: (id: string) => void; maxHeight?: number;
  /** Header per original column index, drawn above the column. */
  columnLabels?: Record<number, string>;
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
    const fit = (gap: number) => (avail ? Math.floor((avail - 2 * PAD - (k - 1) * gap) / k) : W);
    let gap = GAP_X;
    let w = fit(gap);
    if (w < 170 && k > 1) { gap = GAP_X_MIN; w = fit(gap); }
    w = Math.max(W_MIN, Math.min(W, w));
    const head = columnLabels && used.some((c) => columnLabels[c]) ? HEAD : 0;
    const tallest = Math.max(1, ...columns.map((c) => c.length));
    const body = tallest * H + (tallest - 1) * GAP_Y;
    const pos = new Map<string, { x: number; y: number }>();
    columns.forEach((c, i) => {
      const top = PAD + head + (body - (c.length * H + (c.length - 1) * GAP_Y)) / 2;
      c.forEach((id, j) => pos.set(id, { x: PAD + i * (w + gap), y: top + j * (H + GAP_Y) }));
    });
    const heads = used.map((c, i) => ({ x: PAD + i * (w + gap), label: columnLabels?.[c] }));
    const width = PAD * 2 + k * w + (k - 1) * gap;
    const scale = avail && width > avail ? Math.max(SCALE_MIN, avail / width) : 1;
    return { pos, es, heads, head, w, width, height: PAD * 2 + head + body, scale };
  }, [nodes, edges, columnLabels, avail]);

  if (!nodes.length) return null;
  const lit = (e: GraphEdge) => hover != null && (e.from === hover || e.to === hover);
  return (
    <div ref={box} className="overflow-auto rounded-sm border border-border bg-muted/20" style={{ maxHeight }}>
      <svg width={layout.width * layout.scale} height={layout.height * layout.scale} viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Graph of data and methods" className="block">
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
          const a = layout.pos.get(e.from)!;
          const b = layout.pos.get(e.to)!;
          const x1 = a.x + layout.w, y1 = a.y + H / 2, x2 = b.x - 1, y2 = b.y + H / 2;
          const mx = x1 + (x2 - x1) / 2;
          const on = lit(e);
          return (
            <path key={`${e.from}>${e.to}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
              className={`fill-none ${on ? 'stroke-primary' : 'stroke-muted-foreground/45'}`} strokeWidth={on ? 1.5 : 1}
              strokeDasharray={e.dashed ? '3 3' : undefined} markerEnd="url(#lg-arrow)" />
          );
        })}
        {nodes.map((n) => {
          const p = layout.pos.get(n.id);
          if (!p) return null;
          const focus = n.kind === 'focus';
          const dashed = n.kind === 'check' || n.kind === 'hole';
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} onClick={onNodeClick ? () => onNodeClick(n.id) : undefined}
              onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
              className={onNodeClick ? 'cursor-pointer' : undefined}>
              <title>{n.title || [n.label, n.sub].filter(Boolean).join('\n')}</title>
              <rect width={layout.w} height={H} rx={2}
                className={`${focus ? 'fill-accent stroke-primary' : 'fill-background'} ${!focus && hover === n.id ? 'stroke-foreground/60' : !focus ? 'stroke-border' : ''}`}
                strokeWidth={focus ? 1.5 : 1} strokeDasharray={dashed ? '3 2' : undefined} />
              <rect width={3} height={H} rx={1} className={BAR[n.kind]} />
              <text x={12} y={15} className="hc-caps fill-muted-foreground text-[9.5px] font-semibold">{n.tag || TAG[n.kind]}</text>
              <text x={12} y={31} className="fill-foreground text-[12px] font-medium">{clip(n.label, Math.floor((layout.w - 16) / 6.4))}</text>
              {n.sub && <text x={12} y={45} className="fill-muted-foreground font-mono text-[9.5px]">{clip(n.sub, Math.floor((layout.w - 16) / 5.5))}</text>}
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
