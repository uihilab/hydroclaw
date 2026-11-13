import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, ImageOverlay, Polyline, Polygon, CircleMarker, Tooltip } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import OpenFreeMapLayer from '../maps/OpenFreeMapLayer';
import { authenticatedFetch } from '../../utils/api';

// Interactive view of a saved figure, from the <name>.figure.json HydroClaw writes beside every
// figure (compute/skills/_shared/figure_data.py): the plotted data, axis labels and the step
// that made it. Charts zoom (drag), show values on hover and toggle series; rasters zoom and
// pan, show the cell value, change colormap and range, and sit on a basemap when they are in
// longitude and latitude. "Run again" re-runs the step with edited parameters, which writes a
// new static figure (the one the manuscript uses).

type Val = number | string | null;
type Series = { label: string | null; color: string | null; x: Val[]; y: Val[]; width?: number | null; style?: string; marker?: string | null };
type Bars = { label: string | null; orientation: 'vertical' | 'horizontal'; color: string | null; x: Val[]; width: Val[]; y: Val[]; height: Val[] };
type Img = {
  shape: [number, number]; origin: 'upper' | 'lower'; extent: [number, number, number, number];
  data_min: number; data_max: number; values: string; integer: boolean; vmin: number | null; vmax: number | null;
  cmap: string; scale: 'linear' | 'log'; lut?: string[]; alt_luts?: Record<string, string[]>;
  classes?: { from: number; to: number; color: string }[]; label?: string | null;
};
type Axes = {
  title: string | null; xlabel: string | null; ylabel: string | null; xscale: string; yscale: string;
  xdate: boolean; ydate: boolean; xlim: Val[]; ylim: Val[]; aspect: string;
  lines: Series[]; points: Series[]; bars: Bars[]; bands: Series[]; images: Img[];
  // map panels: coordinates are longitude (x) and latitude (y); bounds [west, south, east, north]
  geo?: boolean; bounds?: [number, number, number, number];
  shapes?: { label: string | null; line: string | null; fill: string | null; x: Val[]; y: Val[] }[];
};
export type FigureDoc = {
  version: number; static: string; suptitle?: string | null; axes: Axes[];
  source: { skill: string | null; params: Record<string, unknown>; project: string | null };
};

const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#4b5563', '#ca8a04'];
const num = (v: Val, date: boolean) => (v == null ? NaN : date ? Date.parse(String(v)) : Number(v));

// ── scales and ticks ─────────────────────────────────────────────────────────
function niceTicks(lo: number, hi: number, n = 6) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => (hi - lo) / s <= n) || 10 * p;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-9; t += step) out.push(Number(t.toPrecision(12)));
  return out;
}
function logTicks(lo: number, hi: number) {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) { const t = m * 10 ** e; if (t >= lo && t <= hi) out.push(t); }
  }
  return out.length > 12 ? out.filter((t) => Math.log10(t) % 1 === 0) : out;
}
function fmt(v: number) {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e7 || a < 1e-3) return v.toExponential(1);
  return Number(v.toPrecision(4)).toLocaleString();
}
function fmtDate(ms: number, span: number) {
  const d = new Date(ms);
  if (span > 6 * 365 * 864e5) return String(d.getUTCFullYear());
  if (span > 60 * 864e5) return d.toISOString().slice(0, 7);
  if (span > 2 * 864e5) return d.toISOString().slice(0, 10);
  return d.toISOString().slice(5, 16).replace('T', ' ');
}
const project = (v: number, [d0, d1]: [number, number], [r0, r1]: [number, number], log: boolean) => {
  const f = log ? (Math.log10(v) - Math.log10(d0)) / (Math.log10(d1) - Math.log10(d0)) : (v - d0) / (d1 - d0);
  return r0 + f * (r1 - r0);
};
const unproject = (px: number, [d0, d1]: [number, number], [r0, r1]: [number, number], log: boolean) => {
  const f = (px - r0) / (r1 - r0);
  return log ? 10 ** (Math.log10(d0) + f * (Math.log10(d1) - Math.log10(d0))) : d0 + f * (d1 - d0);
};

// ── chart ────────────────────────────────────────────────────────────────────
type Prepared = { key: string; kind: 'line' | 'points' | 'band'; label: string; color: string; x: number[]; y: number[]; dash?: string };

function Chart({ ax }: { ax: Axes }) {
  const W = 760, H = 380, M = { l: 70, r: 16, t: 14, b: 46 };
  const xlog = ax.xscale === 'log', ylog = ax.yscale === 'log';
  const series = useMemo<Prepared[]>(() => {
    const out: Prepared[] = [];
    const add = (kind: Prepared['kind'], s: Series, i: number) => {
      const x = s.x.map((v) => num(v, ax.xdate)); const y = s.y.map((v) => num(v, ax.ydate));
      out.push({ key: `${kind}${i}`, kind, label: s.label || `${kind} ${i + 1}`, color: s.color || PALETTE[out.length % PALETTE.length], x, y,
        dash: s.style === '--' ? '6 4' : s.style === ':' ? '2 3' : s.style === '-.' ? '6 3 2 3' : undefined });
    };
    ax.bands.forEach((s, i) => add('band', s, i));
    ax.lines.forEach((s, i) => add('line', s, i));
    ax.points.forEach((s, i) => add('points', s, i));
    return out;
  }, [ax]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [xDom, setXDom] = useState<[number, number] | null>(null);
  const [brush, setBrush] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<{ px: number; py: number; x: number; rows: { label: string; color: string; y: number }[] } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const visible = series.filter((s) => !hidden.has(s.key));
  const ok = (v: number, log: boolean) => Number.isFinite(v) && (!log || v > 0);
  const fullX = useMemo<[number, number]>(() => {
    const xs = series.flatMap((s) => s.x.filter((v) => ok(v, xlog)));
    ax.bars.forEach((b) => b.x.forEach((v, i) => { const a = num(v, ax.xdate); const w = Number(b.width[i]); if (Number.isFinite(a)) xs.push(a, a + (b.orientation === 'vertical' ? w : 0)); }));
    const lim = ax.xlim.map((v) => num(v, ax.xdate)).filter((v) => ok(v, xlog));
    const lo = lim.length === 2 ? Math.min(...lim) : Math.min(...xs), hi = lim.length === 2 ? Math.max(...lim) : Math.max(...xs);
    return [lo, hi];
  }, [series, ax, xlog]);
  const xd: [number, number] = xDom || fullX;
  const yd = useMemo<[number, number]>(() => {
    const ys: number[] = [];
    for (const s of visible) s.x.forEach((xv, i) => { if (xv >= xd[0] && xv <= xd[1] && ok(s.y[i], ylog)) ys.push(s.y[i]); });
    ax.bars.forEach((b) => b.height.forEach((h, i) => { const y0 = Number(b.y[i]); const hh = Number(h); if (Number.isFinite(y0)) ys.push(y0, y0 + (b.orientation === 'vertical' ? hh : 0)); }));
    if (!ys.length) { const lim = ax.ylim.map((v) => num(v, ax.ydate)); return [lim[0], lim[1]] as [number, number]; }
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (!xDom) { const lim = ax.ylim.map((v) => num(v, ax.ydate)).filter((v) => ok(v, ylog)); if (lim.length === 2) { lo = Math.min(lo, ...lim); hi = Math.max(hi, ...lim); } }
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = ylog ? 1 : (hi - lo) * 0.04;
    return ylog ? [lo, hi] : [lo - pad, hi + pad];
  }, [visible, xd, ax, ylog, xDom]);
  const rx: [number, number] = [M.l, W - M.r], ry: [number, number] = [H - M.b, M.t];
  const X = (v: number) => project(v, xd, rx, xlog), Y = (v: number) => project(v, yd, ry, ylog);
  const xt = ax.xdate ? niceTicks(xd[0], xd[1]) : xlog ? logTicks(xd[0], xd[1]) : niceTicks(xd[0], xd[1]);
  const yt = ylog ? logTicks(yd[0], yd[1]) : niceTicks(yd[0], yd[1]);
  const xspan = xd[1] - xd[0];

  const toData = (e: React.MouseEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * H;
    return { px, py, x: unproject(px, xd, rx, xlog) };
  };
  const nearest = (xs: number[], x: number) => {
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m; else hi = m; }
    return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi;
  };
  const onMove = (e: React.MouseEvent) => {
    const { px, py, x } = toData(e);
    if (brush) setBrush([brush[0], px]);
    if (px < M.l || px > W - M.r) { setHover(null); return; }
    const rows = visible.filter((s) => s.kind !== 'band' && s.x.length).map((s) => {
      const i = nearest(s.x, x); return { label: s.label, color: s.color, y: s.y[i], xi: s.x[i] };
    }).filter((r) => Number.isFinite(r.y) && Math.abs(X(r.xi) - px) < 40);
    setHover(rows.length ? { px, py, x: rows[0].xi, rows } : null);
  };
  const onUp = () => {
    if (brush && Math.abs(brush[1] - brush[0]) > 6) {
      const a = unproject(Math.min(...brush), xd, rx, xlog), b = unproject(Math.max(...brush), xd, rx, xlog);
      setXDom([a, b]);
    }
    setBrush(null);
  };
  // the button may be released outside the chart: finish the zoom wherever it ends
  const upRef = useRef(onUp);
  upRef.current = onUp;
  useEffect(() => {
    if (!brush) return undefined;
    const up = () => upRef.current();
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, [brush !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = (s: Prepared) => {
    let d = '', pen = false;
    s.x.forEach((xv, i) => {
      const yv = s.y[i];
      if (!ok(xv, xlog) || !ok(yv, ylog)) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${X(xv).toFixed(1)},${Y(yv).toFixed(1)}`; pen = true;
    });
    return d;
  };
  const csv = () => {
    const rows = ['series,x,y'];
    for (const s of visible) s.x.forEach((xv, i) => rows.push(`"${s.label.replace(/"/g, '""')}",${ax.xdate ? new Date(xv).toISOString() : xv},${s.y[i]}`));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    a.download = `${(ax.title || ax.ylabel || 'figure').replace(/[^\w-]+/g, '_')}.csv`; a.click();
  };

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        {series.filter((s) => s.kind !== 'band' || s.label).map((s) => (
          <button key={s.key} type="button" onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(s.key)) n.delete(s.key); else n.add(s.key); return n; })}
            className={`flex items-center gap-1 rounded border border-border px-2 py-0.5 ${hidden.has(s.key) ? 'opacity-40' : ''}`}>
            <span className="inline-block h-2 w-3 rounded-sm" style={{ background: s.color }} />{s.label}
          </button>
        ))}
        <span className="ml-auto text-muted-foreground">Drag to zoom · double-click to reset</span>
        {xDom && <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => setXDom(null)}>Reset</button>}
        <button type="button" className="rounded border border-border px-2 py-0.5" onClick={csv}>Data (CSV)</button>
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded border border-border bg-white text-[11px]"
        onMouseMove={onMove} onMouseLeave={() => setHover(null)}
        onMouseDown={(e) => { const { px } = toData(e); setBrush([px, px]); }} onMouseUp={onUp} onDoubleClick={() => setXDom(null)}>
        <defs><clipPath id="plot"><rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} /></clipPath></defs>
        {yt.map((t) => <g key={`y${t}`}><line x1={M.l} x2={W - M.r} y1={Y(t)} y2={Y(t)} stroke="#e5e7eb" /><text x={M.l - 6} y={Y(t) + 4} textAnchor="end" fill="#374151">{fmt(t)}</text></g>)}
        {xt.map((t) => <g key={`x${t}`}><line y1={M.t} y2={H - M.b} x1={X(t)} x2={X(t)} stroke="#f1f5f9" /><text x={X(t)} y={H - M.b + 16} textAnchor="middle" fill="#374151">{ax.xdate ? fmtDate(t, xspan) : fmt(t)}</text></g>)}
        <g clipPath="url(#plot)">
          {ax.bars.map((b, bi) => b.x.map((xv, i) => {
            const x0 = num(xv, ax.xdate), w = Number(b.width[i]), y0 = Number(b.y[i]), h = Number(b.height[i]);
            if (![x0, w, y0, h].every(Number.isFinite)) return null;
            const xa = X(x0), xb = X(x0 + w), ya = Y(y0), yb = Y(y0 + h);
            return <rect key={`b${bi}-${i}`} x={Math.min(xa, xb)} width={Math.abs(xb - xa)} y={Math.min(ya, yb)} height={Math.abs(yb - ya)} fill={b.color || PALETTE[bi]} opacity={0.85} />;
          }))}
          {visible.filter((s) => s.kind === 'band').map((s) => <path key={s.key} d={`${path(s)}Z`} fill={s.color} opacity={0.25} />)}
          {visible.filter((s) => s.kind === 'line').map((s) => <path key={s.key} d={path(s)} fill="none" stroke={s.color} strokeWidth={1.4} strokeDasharray={s.dash} />)}
          {visible.filter((s) => s.kind === 'points').map((s) => s.x.map((xv, i) => (ok(xv, xlog) && ok(s.y[i], ylog)
            ? <circle key={`${s.key}-${i}`} cx={X(xv)} cy={Y(s.y[i])} r={2.6} fill={s.color} /> : null)))}
        </g>
        <line x1={M.l} x2={M.l} y1={M.t} y2={H - M.b} stroke="#9ca3af" />
        <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} stroke="#9ca3af" />
        {ax.xlabel && <text x={(M.l + W - M.r) / 2} y={H - 8} textAnchor="middle" fill="#111827" fontSize={12}>{ax.xlabel}</text>}
        {ax.ylabel && <text transform={`translate(14 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" fill="#111827" fontSize={12}>{ax.ylabel}</text>}
        {brush && <rect x={Math.min(...brush)} width={Math.abs(brush[1] - brush[0])} y={M.t} height={H - M.t - M.b} fill="#2563eb" opacity={0.12} />}
        {hover && (
          <g pointerEvents="none">
            <line x1={X(hover.x)} x2={X(hover.x)} y1={M.t} y2={H - M.b} stroke="#6b7280" strokeDasharray="3 3" />
            {hover.rows.map((r) => <circle key={r.label} cx={X(hover.x)} cy={Y(r.y)} r={3.5} fill={r.color} stroke="#fff" />)}
            <g transform={`translate(${hover.px + 12 > W - 290 ? hover.px - 292 : hover.px + 12} ${M.t + 6})`}>
              <rect width={280} height={18 + 15 * hover.rows.length} rx={4} fill="#fff" stroke="#d1d5db" />
              <text x={8} y={13} fill="#111827" fontWeight={600}>{ax.xdate ? new Date(hover.x).toISOString().slice(0, 16).replace('T', ' ').replace(/ 00:00$/, '') : fmt(hover.x)}</text>
              {hover.rows.map((r, i) => <text key={r.label} x={8} y={28 + 15 * i} fill={r.color}>{`${r.label.length > 36 ? `${r.label.slice(0, 35)}…` : r.label}: ${fmt(r.y)}`}</text>)}
            </g>
          </g>
        )}
      </svg>
    </div>
  );
}

// ── raster ───────────────────────────────────────────────────────────────────
function decode(img: Img) {
  const bin = atob(img.values);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const q = new Uint16Array(bytes.buffer);
  const span = img.data_max - img.data_min;
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) {
    const v = img.data_min + (q[i] / 65534) * span;
    out[i] = q[i] === 65535 ? NaN : img.integer ? Math.round(v) : v;
  }
  return out;
}
const hexRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ── map ──────────────────────────────────────────────────────────────────────
// A panel is a map when the exporter marked it, or (figures saved before that) when its axes
// are labelled longitude and latitude and its limits fit them.
const inRange = (v: Val[], lim: number) => v.length === 2 && v.every((x) => typeof x === 'number' && Math.abs(x) <= lim);
const isMap = (ax: Axes) => Boolean(ax.geo)
  || (/lon/i.test(ax.xlabel || '') && /lat/i.test(ax.ylabel || '') && inRange(ax.xlim, 180) && inRange(ax.ylim, 90));
const latlngs = (s: { x: Val[]; y: Val[] }) => s.x.map((x, i) => [Number(s.y[i]), Number(x)] as [number, number])
  .filter(([la, lo]) => Number.isFinite(la) && Number.isFinite(lo));
const mapBounds = (ax: Axes): [[number, number], [number, number]] => {
  if (ax.bounds) return [[ax.bounds[1], ax.bounds[0]], [ax.bounds[3], ax.bounds[2]]];
  const [x0, x1] = ax.xlim.map(Number); const [y0, y1] = ax.ylim.map(Number);
  return [[Math.min(y0, y1), Math.min(x0, x1)], [Math.max(y0, y1), Math.max(x0, x1)]];
};

function VectorLayers({ ax }: { ax: Axes }) {
  return (
    <>
      {(ax.shapes || []).map((s, i) => (s.fill
        ? <Polygon key={`s${i}`} positions={latlngs(s)} pathOptions={{ color: s.line || '#374151', weight: 1.2, fillColor: s.fill, fillOpacity: 0.35 }}>{s.label && <Tooltip>{s.label}</Tooltip>}</Polygon>
        : <Polyline key={`s${i}`} positions={latlngs(s)} pathOptions={{ color: s.line || '#374151', weight: 1.5 }}>{s.label && <Tooltip>{s.label}</Tooltip>}</Polyline>))}
      {ax.bands.map((s, i) => <Polygon key={`b${i}`} positions={latlngs(s)} pathOptions={{ color: s.color || '#374151', weight: 1, fillOpacity: 0.25 }} />)}
      {ax.lines.map((s, i) => <Polyline key={`l${i}`} positions={latlngs(s)} pathOptions={{ color: s.color || '#1f4e79', weight: s.width || 1.5 }}>{s.label && <Tooltip>{s.label}</Tooltip>}</Polyline>)}
      {ax.points.map((s, i) => s.x.map((x, j) => {
        const la = Number(s.y[j]); const lo = Number(x);
        if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
        const v = (s as Series & { value?: Val[] }).value?.[j];
        return (
          <CircleMarker key={`p${i}-${j}`} center={[la, lo]} radius={5} pathOptions={{ color: '#111827', weight: 1, fillColor: s.color || '#1f4e79', fillOpacity: 0.9 }}>
            <Tooltip>{[s.label, v != null ? fmt(Number(v)) : null, `${la.toFixed(4)}, ${lo.toFixed(4)}`].filter(Boolean).join(' · ')}</Tooltip>
          </CircleMarker>
        );
      }))}
    </>
  );
}

function GeoPanel({ ax }: { ax: Axes }) {
  const legend = [...(ax.shapes || []).map((s) => [s.label, s.fill || s.line]), ...ax.lines.map((s) => [s.label, s.color]), ...ax.points.map((s) => [s.label, s.color])]
    .filter(([l]) => l && !String(l).startsWith('_')) as [string, string | null][];
  return (
    <div className="space-y-1">
      <MapContainer bounds={mapBounds(ax)} className="h-[26rem] w-full rounded border border-border" scrollWheelZoom>
        <OpenFreeMapLayer />
        <VectorLayers ax={ax} />
      </MapContainer>
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {legend.filter(([l], i, a) => a.findIndex(([m]) => m === l) === i).map(([l, c]) => (
          <span key={l} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c || '#1f4e79' }} />{l}</span>
        ))}
        <span className="ml-auto font-mono">Map: scroll to zoom, hover a feature for its values</span>
      </div>
    </div>
  );
}

function Raster({ ax, img }: { ax: Axes; img: Img }) {
  const vals = useMemo(() => decode(img), [img]);
  const [rows, cols] = img.shape;
  const [cmap, setCmap] = useState(img.cmap);
  const [lo, setLo] = useState(img.vmin ?? img.data_min);
  const [hi, setHi] = useState(img.vmax ?? img.data_max);
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const [onMap, setOnMap] = useState(() => Boolean(ax.geo));
  const [opacity, setOpacity] = useState(0.8);
  const [url, setUrl] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const [x0, x1, y0, y1] = img.extent;
  const geographic = Boolean(ax.geo) || Math.abs(x0) <= 180 && Math.abs(x1) <= 180 && Math.abs(y0) <= 90 && Math.abs(y1) <= 90
    && /lon/i.test(ax.xlabel || '') && /lat/i.test(ax.ylabel || '');
  const luts = useMemo(() => ({ [img.cmap]: img.lut || [], ...(img.alt_luts || {}) }), [img]);

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    c.width = cols; c.height = rows;
    const ctx = c.getContext('2d')!; const im = ctx.createImageData(cols, rows);
    const lut = (luts[cmap] || []).map(hexRgb);
    const log = img.scale === 'log';
    const a = log ? Math.log10(Math.max(lo, 1e-12)) : lo, b = log ? Math.log10(Math.max(hi, 1e-12)) : hi;
    for (let r = 0; r < rows; r++) {
      const src = img.origin === 'lower' ? rows - 1 - r : r;
      for (let k = 0; k < cols; k++) {
        const v = vals[src * cols + k]; const o = (r * cols + k) * 4;
        if (!Number.isFinite(v)) { im.data[o + 3] = 0; continue; }
        let rgb: number[] | undefined;
        if (img.classes) { const c2 = img.classes.find((c3) => v >= c3.from && v < c3.to); rgb = c2 ? hexRgb(c2.color) : undefined; }
        else if (lut.length) {
          const t = ((log ? Math.log10(Math.max(v, 1e-12)) : v) - a) / ((b - a) || 1);
          rgb = lut[Math.max(0, Math.min(lut.length - 1, Math.round(t * (lut.length - 1))))];
        }
        if (!rgb) { im.data[o + 3] = 0; continue; }
        im.data[o] = rgb[0]; im.data[o + 1] = rgb[1]; im.data[o + 2] = rgb[2]; im.data[o + 3] = 255;
      }
    }
    ctx.putImageData(im, 0, 0);
    setUrl(c.toDataURL());
  }, [vals, rows, cols, cmap, lo, hi, img, luts]);

  const onWheel = (e: React.WheelEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    setView((v) => {
      const s = Math.max(1, Math.min(40, v.s * (e.deltaY < 0 ? 1.25 : 0.8)));
      return { s, tx: mx - ((mx - v.tx) * s) / v.s, ty: my - ((my - v.ty) * s) / v.s };
    });
  };
  const onMove = (e: React.MouseEvent) => {
    if (drag.current) { const d = drag.current; setView((v) => ({ ...v, tx: d.tx + e.clientX - d.x, ty: d.ty + e.clientY - d.y })); }
    if (!shown.current) return;
    const r = shown.current.getBoundingClientRect();   // the image as drawn, zoom and pan included
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) { setHover(null); return; }
    const k = Math.min(cols - 1, Math.floor(fx * cols)), rr = Math.min(rows - 1, Math.floor(fy * rows));
    const v = vals[(img.origin === 'lower' ? rows - 1 - rr : rr) * cols + k];
    const xc = x0 + fx * (x1 - x0), yc = y1 - fy * (y1 - y0);
    setHover(`${fmt(xc)}, ${fmt(yc)} → ${Number.isFinite(v) ? fmt(v) : 'no data'}${img.label ? ` ${img.label.replace(/^.*\(([^)]*)\)\s*$/, '$1')}` : ''}`);
  };
  const aspect = ax.aspect === 'equal' ? Math.abs((x1 - x0) / (y1 - y0)) : cols / rows;

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        {!img.classes && Object.keys(luts).length > 1 && (
          <select value={cmap} onChange={(e) => setCmap(e.target.value)} className="rounded border border-border bg-background px-1 py-0.5">
            {Object.keys(luts).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        )}
        {!img.classes && (
          <>
            <label className="flex items-center gap-1">min <input type="number" value={Number(lo.toPrecision(5))} step="any" onChange={(e) => setLo(Number(e.target.value))} className="w-20 rounded border border-border bg-background px-1" /></label>
            <label className="flex items-center gap-1">max <input type="number" value={Number(hi.toPrecision(5))} step="any" onChange={(e) => setHi(Number(e.target.value))} className="w-20 rounded border border-border bg-background px-1" /></label>
            <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => { setLo(img.vmin ?? img.data_min); setHi(img.vmax ?? img.data_max); setCmap(img.cmap); }}>Reset colours</button>
          </>
        )}
        {geographic && <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => setOnMap((m) => !m)}>{onMap ? 'Plain view' : 'On basemap'}</button>}
        {onMap && <label className="flex items-center gap-1">opacity <input type="range" min={0.1} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} /></label>}
        {!onMap && view.s > 1 && <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => setView({ s: 1, tx: 0, ty: 0 })}>Reset zoom</button>}
        <span className="ml-auto font-mono text-muted-foreground">{hover || (onMap ? 'Map: scroll to zoom' : 'Scroll to zoom, drag to pan')}</span>
      </div>
      <canvas ref={canvas} className="hidden" />
      {onMap ? (
        <MapContainer bounds={[[y0, x0], [y1, x1]]} className="h-[26rem] w-full rounded border border-border" scrollWheelZoom>
          <OpenFreeMapLayer />
          {url && <ImageOverlay url={url} bounds={[[y0, x0], [y1, x1]]} opacity={opacity} className="hc-cells" />}
          <VectorLayers ax={ax} />
          <style>{'.hc-cells{image-rendering:pixelated}'}</style>
        </MapContainer>
      ) : (
        <div className="relative overflow-hidden rounded border border-border bg-[repeating-conic-gradient(#f3f4f6_0_25%,#fff_0_50%)] bg-[length:16px_16px]"
          style={{ aspectRatio: String(aspect), maxHeight: '28rem' }}
          onWheel={onWheel} onMouseMove={onMove} onMouseLeave={() => { setHover(null); drag.current = null; }}
          onMouseDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty }; }} onMouseUp={() => { drag.current = null; }}>
          {url && <img ref={shown} src={url} alt={ax.title || 'raster'} draggable={false} className="absolute left-0 top-0 h-full w-full"
            style={{ imageRendering: 'pixelated', transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`, transformOrigin: '0 0' }} />}
        </div>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>{ax.xlabel}: {fmt(x0)} to {fmt(x1)} · {ax.ylabel}: {fmt(y0)} to {fmt(y1)}</span>
        {img.classes ? (
          img.classes.map((c) => <span key={c.from} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5" style={{ background: c.color }} />{fmt((c.from + c.to) / 2)}</span>)
        ) : (
          <span className="flex items-center gap-1">{fmt(lo)}
            <span className="inline-block h-2.5 w-28 rounded-sm" style={{ background: `linear-gradient(to right, ${(luts[cmap] || []).filter((_, i) => i % 32 === 0).join(',')})` }} />
            {fmt(hi)} {img.label || ''}</span>
        )}
      </div>
    </div>
  );
}

// ── re-run ───────────────────────────────────────────────────────────────────
function Rerun({ doc, onDone }: { doc: FigureDoc; onDone: () => void }) {
  const [text, setText] = useState(() => JSON.stringify(doc.source.params, null, 2));
  const [state, setState] = useState<{ busy: boolean; msg: string | null; error: boolean }>({ busy: false, msg: null, error: false });
  const run = useCallback(async () => {
    let payload: unknown;
    try { payload = JSON.parse(text); } catch (e) { setState({ busy: false, msg: `Parameters are not valid JSON: ${(e as Error).message}`, error: true }); return; }
    setState({ busy: true, msg: 'Running…', error: false });
    try {
      const r = await authenticatedFetch('/api/hydro-fetch/run', { method: 'POST', body: JSON.stringify({ skillId: doc.source.skill, projectPath: doc.source.project, payload }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `HTTP ${r.status}`); }
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ''; let last: { type?: string; message?: string } = {};
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        for (const line of buf.split('\n').slice(0, -1)) {
          if (!line.startsWith('data:')) continue;
          try { const ev = JSON.parse(line.slice(5)); if (ev?.type) { last = ev; if (ev.message) setState({ busy: true, msg: ev.message, error: false }); } } catch { /* partial line */ }
        }
        buf = buf.slice(buf.lastIndexOf('\n') + 1);
      }
      if (last.type === 'error') throw new Error(last.message || 'the step failed');
      setState({ busy: false, msg: 'Done: the figure and its data were written again.', error: false });
      onDone();
    } catch (e) {
      setState({ busy: false, msg: (e as Error).message, error: true });
    }
  }, [text, doc, onDone]);
  if (!doc.source.skill || !doc.source.project) return <p className="text-xs text-muted-foreground">This figure does not record the step that made it, so it cannot be re-run from here.</p>;
  return (
    <details className="rounded border border-border p-2 text-xs">
      <summary className="cursor-pointer font-medium text-foreground">Re-make the static figure · <span className="font-mono">{doc.source.skill}</span></summary>
      <p className="mt-2 text-muted-foreground">These are the parameters the step ran with. Edit them (colour limits, units, names, output folder) and run the step again; it writes a new {doc.static} and data for this view. The step goes through the same checks as a planned run.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} className="mt-2 h-40 w-full rounded border border-border bg-background p-2 font-mono text-[11px]" />
      <div className="mt-2 flex items-center gap-3">
        <button type="button" disabled={state.busy} onClick={run} className="rounded bg-primary px-3 py-1 text-primary-foreground disabled:opacity-50">{state.busy ? 'Running…' : 'Run again'}</button>
        {state.msg && <span className={state.error ? 'text-red-600' : 'text-muted-foreground'}>{state.msg}</span>}
      </div>
    </details>
  );
}

// ── the viewer ───────────────────────────────────────────────────────────────
export default function FigureViewer({ dataUrl, imageUrl, title, onClose, onUpdated }: {
  dataUrl: string; imageUrl: string; title: string; onClose: () => void; onUpdated?: () => void;
}) {
  const [doc, setDoc] = useState<FigureDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [showStatic, setShowStatic] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`${dataUrl}&v=${stamp}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { if (live) setDoc(d); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [dataUrl, stamp]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-4xl rounded-lg border border-border bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-3">
          <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
          <button type="button" className="ml-auto rounded border border-border px-2 py-0.5 text-xs" onClick={() => setShowStatic((s) => !s)}>{showStatic ? 'Interactive' : 'Static figure'}</button>
          <button type="button" className="rounded border border-border px-2 py-0.5 text-xs" onClick={onClose}>Close</button>
        </div>
        {error && <p className="text-sm text-red-600">Could not read the figure data: {error}</p>}
        {showStatic && <img src={`${imageUrl}&v=${stamp}`} alt={title} className="w-full bg-white" />}
        {!showStatic && doc && (
          <div className="space-y-5">
            {doc.suptitle && <p className="text-sm font-medium">{doc.suptitle}</p>}
            {doc.axes.map((ax, i) => (
              <div key={i}>
                {ax.title && <p className="mb-1 text-xs font-medium text-foreground">{ax.title}</p>}
                {ax.images.length ? ax.images.map((img, j) => <Raster key={`${stamp}-${j}`} ax={ax} img={img} />) : isMap(ax) ? <GeoPanel key={stamp} ax={ax} /> : <Chart key={stamp} ax={ax} />}
              </div>
            ))}
          </div>
        )}
        {doc && <div className="mt-4"><Rerun doc={doc} onDone={() => { setStamp(Date.now()); onUpdated?.(); }} /></div>}
      </div>
    </div>
  );
}
