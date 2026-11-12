import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

// The whole method graph as one zoomable map, drawn in the app's neutral palette with a single
// accent (the theme's primary) for the chosen capability and the path into it. Domains are
// outlined regions; zoomed out, the links between two domains are drawn as one bundle with its
// count (solid where the types name the same variable, dashed for analyses that take any
// series); zooming in shows the individual links, then each capability's methods, then their
// implementations. Labels are drawn at screen size and never overlap. Scroll to zoom, drag to
// pan; choosing a capability (here or in the list) moves the view to it. Its details are shown
// beside the map by the page, not on top of it.

export type Atlas = {
  capabilities: { id: string; label: string; domain: string; family: string }[];
  methods: { id: string; label: string; capability: string; impls: string[] }[];
  datasets: { id: string; label: string; fetch: string; domain?: string }[];
  links: { from: string; to: string }[];
  generic?: { a: string; b: string; count: number }[];
};

const WORLD = { w: 1700, h: 1000 };
const ANCHOR: Record<string, [number, number]> = {
  glue: [300, 330], hydrology: [830, 230], hydroclimate: [1330, 330], statistics: [760, 560],
  geospatial: [430, 790], water_quality: [1040, 830], ocean_coastal: [1440, 720],
  snow: [1080, 110], flash_flood: [1180, 540], urban: [740, 880],
};
const NAME: Record<string, string> = {
  glue: 'Shared methodology', hydrology: 'Hydrology', hydroclimate: 'Hydroclimate', statistics: 'Statistics',
  geospatial: 'Geospatial', water_quality: 'Water quality', ocean_coastal: 'Ocean and coastal',
  snow: 'Snow and ice', flash_flood: 'Flash floods', urban: 'Urban hydrology',
};
// Space left between domain regions, so a domain name above its region never sits on its neighbour.
const GAP = 30;
const MOVE_MS = 700;
const SHOW_METHODS = 2.2;   // zoom factors at which more detail appears
const SHOW_IMPLS = 4;

type P = { x: number; y: number };
type Kind = 'capability' | 'method' | 'implementation' | 'dataset';
type N = P & { id: string; kind: Kind; label: string; domain: string; parent?: string; degree: number };
type View = { x: number; y: number; w: number; h: number };
type Rect = { x0: number; y0: number; x1: number; y1: number };

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

function hull(ps: P[]) {
  const s = [...ps].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: P, a: P, b: P) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: P[] = [], hi: P[] = [];
  for (const p of s) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...s].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

function build(atlas: Atlas) {
  const nodes = new Map<string, N>();
  const degree = new Map<string, number>();
  for (const l of atlas.links) { degree.set(l.from, (degree.get(l.from) || 0) + 1); degree.set(l.to, (degree.get(l.to) || 0) + 1); }
  const byDomain = new Map<string, Atlas['capabilities']>();
  for (const c of atlas.capabilities) (byDomain.get(c.domain) || byDomain.set(c.domain, []).get(c.domain)!).push(c);
  const methodsOf = new Map<string, Atlas['methods']>();
  for (const m of atlas.methods) (methodsOf.get(m.capability) || methodsOf.set(m.capability, []).get(m.capability)!).push(m);
  for (const [domain, caps] of byDomain) {
    const [ax, ay] = ANCHOR[domain] || [WORLD.w / 2, WORLD.h / 2];
    const r = rng(domain);
    [...caps].sort((a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)).forEach((c, i) => {
      const rad = 32 * Math.sqrt(i + 0.6) + r() * 6;
      const th = i * 2.39996 + r() * 0.3;
      nodes.set(c.id, { id: c.id, kind: 'capability', label: c.label, domain, degree: degree.get(c.id) || 0,
        x: ax + rad * Math.cos(th) * 1.2, y: ay + rad * Math.sin(th) * 0.92 });
    });
  }
  // Move the domains apart until their regions do not overlap.
  const doms = [...byDomain.keys()].map((d) => {
    const [ax, ay] = ANCHOR[d] || [WORLD.w / 2, WORLD.h / 2];
    const ps = [...nodes.values()].filter((n) => n.domain === d);
    return { d, x: ax, y: ay, x0: ax, y0: ay, r: Math.max(...ps.map((p) => Math.hypot(p.x - ax, p.y - ay))) + 46 };
  });
  for (let it = 0; it < 400; it++) {
    let moved = false;
    for (let i = 0; i < doms.length; i++) for (let j = i + 1; j < doms.length; j++) {
      const a = doms[i], b = doms[j];
      const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1, need = a.r + b.r + GAP;
      if (dist < need) {
        const push = (need - dist) / 2 + 0.5, ux = dx / dist, uy = dy / dist;
        a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push; moved = true;
      }
    }
    if (!moved) break;
  }
  const shift = new Map(doms.map((o) => [o.d, { dx: o.x - o.x0, dy: o.y - o.y0 }]));
  for (const n of nodes.values()) { const s = shift.get(n.domain); if (s) { n.x += s.dx; n.y += s.dy; } }
  for (const c of atlas.capabilities) {
    const p = nodes.get(c.id)!;
    const ms = methodsOf.get(c.id) || [];
    const r = rng(c.id);
    const off = r() * Math.PI * 2;
    ms.forEach((m, j) => {
      const th = off + (2 * Math.PI * j) / Math.max(ms.length, 1);
      const mp = { x: p.x + 13 * Math.cos(th), y: p.y + 13 * Math.sin(th) };
      nodes.set(`m:${m.id}`, { id: `m:${m.id}`, kind: 'method', label: m.label, domain: c.domain, parent: c.id, degree: 0, ...mp });
      m.impls.forEach((imp, k) => {
        const t2 = th + (k - (m.impls.length - 1) / 2) * 0.75;
        nodes.set(`i:${m.id}:${k}`, { id: `i:${m.id}:${k}`, kind: 'implementation', label: imp, domain: c.domain, parent: `m:${m.id}`, degree: 0,
          x: mp.x + 6 * Math.cos(t2), y: mp.y + 6 * Math.sin(t2) });
      });
    });
  }
  for (const d of atlas.datasets) {
    const host = nodes.get(d.fetch);
    const a = ANCHOR[d.domain || ''] || [WORLD.w / 2, WORLD.h / 2];
    const sh = shift.get(d.domain || '') || { dx: 0, dy: 0 };
    const base = host || { x: a[0] + sh.dx, y: a[1] + sh.dy };
    const r = rng(d.id);
    const th = r() * Math.PI * 2;
    nodes.set(`d:${d.id}`, { id: `d:${d.id}`, kind: 'dataset', label: d.label, domain: host?.domain || d.domain || '', parent: host ? d.fetch : undefined, degree: 0,
      x: base.x + (20 + r() * 8) * Math.cos(th), y: base.y + (20 + r() * 8) * Math.sin(th) });
  }
  const line = (a: P, b: P) => `M${a.x.toFixed(1)},${a.y.toFixed(1)}L${b.x.toFixed(1)},${b.y.toFixed(1)}`;
  let tree = '';
  for (const n of nodes.values()) { const q = n.parent && nodes.get(n.parent); if (q && n.kind !== 'dataset') tree += line(q, n); }
  let fetchLines = '';
  for (const n of nodes.values()) { const q = n.parent && nodes.get(n.parent); if (q && n.kind === 'dataset') fetchLines += line(q, n); }
  let inner = '';
  let crossAll = '';
  const pairs = new Map<string, number>();    // links between domains, counted per pair
  for (const l of atlas.links) {
    const a = nodes.get(l.from), b = nodes.get(l.to);
    if (!a || !b) continue;
    if (a.domain === b.domain) inner += line(a, b);
    else {
      crossAll += line(a, b);
      const key = [a.domain, b.domain].sort().join('|');
      pairs.set(key, (pairs.get(key) || 0) + 1);
    }
  }
  const domains = [...byDomain.keys()].map((d) => {
    const ps = [...nodes.values()].filter((n) => n.domain === d);
    const pad = 26;
    const h = hull(ps.flatMap((p) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => ({ x: p.x + pad * Math.cos(i * Math.PI / 6), y: p.y + pad * Math.sin(i * Math.PI / 6) }))));
    const top = h.reduce((m, p) => (p.y < m.y ? p : m), h[0]);
    const cx = ps.reduce((s, n) => s + n.x, 0) / ps.length, cy = ps.reduce((s, n) => s + n.y, 0) / ps.length;
    return { id: d, hull: h, path: `M${h.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}Z`, top: { x: cx, y: top.y }, centre: { x: cx, y: cy } };
  });
  // A bundle runs between the region outlines, not through them.
  const exit = (poly: P[], from: P, to: P) => {
    let best = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const rx = to.x - from.x, ry = to.y - from.y, sx = b.x - a.x, sy = b.y - a.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((a.x - from.x) * sy - (a.y - from.y) * sx) / den, u = ((a.x - from.x) * ry - (a.y - from.y) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) best = Math.max(best, t);
    }
    return { x: from.x + (to.x - from.x) * best, y: from.y + (to.y - from.y) * best };
  };
  const bundle = (a: string, b: string, count: number, generic: boolean) => {
    const A = domains.find((x) => x.id === a), B = domains.find((x) => x.id === b);
    if (!A || !B) return null;
    return { a, b, count, generic, p: exit(A.hull, A.centre, B.centre), q: exit(B.hull, B.centre, A.centre) };
  };
  const bundles = [
    ...[...pairs.entries()].map(([key, count]) => { const [a, b] = key.split('|'); return bundle(a, b, count, false); }),
    ...(atlas.generic || []).map((g) => bundle(g.a, g.b, g.count, true)),
  ].filter(Boolean) as { a: string; b: string; count: number; generic: boolean; p: P; q: P }[];
  const xs = [...nodes.values()].map((n) => n.x), ys = [...nodes.values()].map((n) => n.y);
  const bounds = { x0: Math.min(...xs) - 30, y0: Math.min(...ys) - 50, x1: Math.max(...xs) + 30, y1: Math.max(...ys) + 25 };
  return { all: [...nodes.values()], byId: nodes, tree, fetchLines, inner, crossAll, domains, bundles, bounds };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export default function MethodAtlas({ atlas, selected, onSelect, height = 440 }: {
  atlas: Atlas; selected: string | null; onSelect: (id: string | null) => void; height?: number;
}) {
  const HEIGHT = height;
  const G = useMemo(() => build(atlas), [atlas]);
  const wrap = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(700);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setPx(el.clientWidth || 700));
    ro.observe(el);
    setPx(el.clientWidth || 700);
    return () => ro.disconnect();
  }, []);
  const aspect = px / HEIGHT;
  const fit = useCallback((r: Rect, minW = 0): View => {
    let w = Math.max(r.x1 - r.x0, minW), h = r.y1 - r.y0;
    if (w / h > aspect) h = w / aspect; else w = h * aspect;
    return { x: (r.x0 + r.x1) / 2 - w / 2, y: (r.y0 + r.y1) / 2 - h / 2, w, h };
  }, [aspect]);
  const whole = useMemo(() => fit(G.bounds), [fit, G]);
  const [showGeneric, setShowGeneric] = useState(true);
  const tools = useRef<HTMLDivElement>(null);
  const [toolsW, setToolsW] = useState(260);
  useLayoutEffect(() => { if (tools.current) setToolsW(tools.current.offsetWidth + 12); });

  const focus = useMemo(() => {
    if (!selected || !G.byId.has(selected)) return null;
    const into = [...new Set(atlas.links.filter((l) => l.to === selected).map((l) => l.from))];
    const out = [...new Set(atlas.links.filter((l) => l.from === selected).map((l) => l.to))];
    const ms = atlas.methods.filter((m) => m.capability === selected);
    const taken: [string, string][] = into.map((u) => [u, selected]);
    const tree: [string, string][] = [];
    for (const m of ms) { tree.push([selected, `m:${m.id}`]); m.impls.forEach((_, k) => tree.push([`m:${m.id}`, `i:${m.id}:${k}`])); }
    const ds = atlas.datasets.filter((d) => d.fetch === selected);
    for (const d of ds) tree.push([d.fetch, `d:${d.id}`]);
    const uses: [string, string][] = out.map((v) => [selected, v]);
    const lit = new Set<string>([selected, ...taken.flat(), ...tree.flat(), ...uses.flat()]);
    return { taken, tree, uses, lit, into, out, methods: ms };
  }, [selected, G, atlas]);

  // Camera
  const [view, setView] = useState<View>(whole);
  const viewRef = useRef(view);
  viewRef.current = view;
  const anim = useRef(0);
  const animateTo = useCallback((to: View) => {
    cancelAnimationFrame(anim.current);
    const from = viewRef.current;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setView(to); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / MOVE_MS), e = ease(t);
      setView({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e });
      if (t < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, []);
  // The chosen capability in the middle, with everything it links to in view.
  const focusView = useMemo(() => {
    if (!focus || !selected) return whole;
    const c = G.byId.get(selected)!;
    // its inputs, methods and datasets, and the uses that lie near it; distant uses run off the edge
    const near = new Set([...focus.taken.flat(), ...focus.tree.flat(), ...focus.out.filter((id) => { const n = G.byId.get(id); return n && Math.hypot(n.x - c.x, n.y - c.y) < 240; })]);
    const ps = [...near].map((id) => G.byId.get(id)).filter(Boolean) as N[];
    const dx = Math.max(60, ...ps.map((p) => Math.abs(p.x - c.x))) + 50, dy = Math.max(45, ...ps.map((p) => Math.abs(p.y - c.y))) + 40;
    const v = fit({ x0: c.x - dx, y0: c.y - dy, x1: c.x + dx, y1: c.y + dy }, 260);
    return v.w > whole.w ? whole : v;
  }, [focus, selected, G, whole, fit]);
  useEffect(() => { animateTo(focusView); }, [focusView, animateTo]);
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  // Wheel zoom around the pointer; drag to pan.
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(anim.current);
      const r = el.getBoundingClientRect();
      const v = viewRef.current;
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      const w = Math.min(whole.w * 1.4, Math.max(80, v.w * Math.exp(e.deltaY * 0.0016))), h = w / aspect;
      setView({ x: v.x + fx * (v.w - w), y: v.y + fy * (v.h - h), w, h });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [whole, aspect]);
  const drag = useRef<{ x: number; y: number; v: View; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pointer, setPointer] = useState<P>({ x: 0, y: 0 });
  const [hover, setHover] = useState<N | null>(null);
  const onDown = (e: React.PointerEvent) => { cancelAnimationFrame(anim.current); drag.current = { x: e.clientX, y: e.clientY, v: viewRef.current, moved: false }; };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) { d.moved = true; setDragging(true); }
      if (d.moved) { const k = d.v.w / px; setView({ ...d.v, x: d.v.x - dx * k, y: d.v.y - dy * k }); }
    }
    const r = svgRef.current!.getBoundingClientRect();
    setPointer({ x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const onUp = () => { setDragging(false); setTimeout(() => { drag.current = null; }, 0); };
  const zoomBy = (f: number) => { const v = viewRef.current; const w = Math.min(whole.w * 1.4, Math.max(80, v.w * f)); animateTo({ x: v.x + (v.w - w) / 2, y: v.y + (v.h - w / aspect) / 2, w, h: w / aspect }); };

  const k = view.w / px;
  const zoomed = whole.w / view.w;
  const scr = (p: P) => ({ x: (p.x - view.x) / k, y: (p.y - view.y) / k });
  const showMethods = zoomed >= SHOW_METHODS || (!!focus && zoomed > 1.6);
  const showImpls = zoomed >= SHOW_IMPLS;
  const showBundles = !focus && zoomed < SHOW_METHODS;
  const bundles = G.bundles.filter((b) => showGeneric || !b.generic);
  // A solid and a dashed bundle between the same two domains sit side by side.
  const offsetOf = (b: { a: string; b: string; generic: boolean }) =>
    (bundles.some((o) => o !== b && o.a === b.a && o.b === b.b) ? (b.generic ? 5 : -5) : 0);
  const bundleLine = (b: (typeof bundles)[number]) => {
    const s = scr(b.p), t = scr(b.q);
    const L = Math.hypot(t.x - s.x, t.y - s.y) || 1, o = offsetOf(b);
    const nx = (-(t.y - s.y) / L) * o, ny = ((t.x - s.x) / L) * o;
    return { x1: s.x + nx, y1: s.y + ny, x2: t.x + nx, y2: t.y + ny };
  };

  // Labels at screen size, in priority order, never overlapping.
  const labels = useMemo(() => {
    type L = { x: number; y: number; text: string; size: number; weight: number; cls: string; anchor: 'start' | 'end' | 'middle'; caps?: boolean };
    const out: L[] = [];
    const used: Rect[] = [];
    const pills: { x: number; y: number; count: number; key: string; generic: boolean }[] = [];
    used.push({ x0: 0, y0: 0, x1: toolsW, y1: 38 });
    used.push({ x0: 0, y0: HEIGHT - 30, x1: focus ? 200 : 380, y1: HEIGHT });   // the legend   // the buttons
    const place = (text: string, at: P, size: number, weight: number, cls: string, opts: { caps?: boolean; gap?: number; pos?: string[] } = {}) => {
      const s = scr(at);
      const w = text.length * size * (opts.caps ? 0.62 : 0.55), h = size * 1.3, gap = opts.gap ?? 7;
      for (const pos of opts.pos || ['r', 'l', 'a', 'b']) {
        const o = pos === 'r' ? { x: s.x + gap, y: s.y - h / 2, a: 'start' as const } : pos === 'l' ? { x: s.x - gap - w, y: s.y - h / 2, a: 'end' as const }
          : pos === 'a' ? { x: s.x - w / 2, y: s.y - gap - h, a: 'middle' as const } : pos === 'c' ? { x: s.x - w / 2, y: s.y - h / 2, a: 'middle' as const }
            : { x: s.x - w / 2, y: s.y + gap, a: 'middle' as const };
        // A centred name near the edge moves inward rather than being dropped.
        if (o.a === 'middle') o.x = Math.min(Math.max(o.x, 7), px - 7 - w);
        const box = { x0: o.x - 3, y0: o.y - 1, x1: o.x + w + 3, y1: o.y + h + 1 };
        if (box.x0 < 4 || box.x1 > px - 4 || box.y0 < 4 || box.y1 > HEIGHT - 4) continue;
        if (used.some((t) => overlaps(t, box))) continue;
        used.push(box);
        out.push({ x: o.a === 'start' ? o.x : o.a === 'end' ? o.x + w : o.x + w / 2, y: o.y + h * 0.76, text, size, weight, cls, anchor: o.a, caps: opts.caps });
        return true;
      }
      return false;
    };
    if (focus && selected) place(clip(G.byId.get(selected)!.label, 48), G.byId.get(selected)!, 14, 600, 'fill-foreground', { gap: 12 });
    for (const d of G.domains) {
      const name = NAME[d.id] || d.id;
      if (!place(name, d.top, 13, 600, 'fill-muted-foreground', { caps: true, gap: 4, pos: ['a', 'c', 'b'] }))
        place(name, d.centre, 13, 600, 'fill-muted-foreground', { caps: true, gap: 0, pos: ['c', 'a', 'b'] });
    }
    if (showBundles) {
      for (const b of bundles.filter((x) => !x.generic)) {
        const { x1, y1, x2, y2 } = bundleLine(b);
        const w = String(b.count).length * 7 + 14;
        for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
          const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
          const box = { x0: x - w / 2 - 1, y0: y - 10, x1: x + w / 2 + 1, y1: y + 10 };
          if (box.x0 < 4 || box.x1 > px - 4 || box.y0 < 4 || box.y1 > HEIGHT - 4 || used.some((u) => overlaps(u, box))) continue;
          used.push(box);
          pills.push({ x, y, count: b.count, key: `${b.a}|${b.b}|${b.generic}`, generic: b.generic });
          break;
        }
      }
    }
    if (focus) {
      for (const id of new Set([...focus.into, ...focus.out])) { const n = G.byId.get(id); if (n) place(clip(n.label, 36), n, 12.5, 500, 'fill-foreground'); }
      if (zoomed > 2.6) for (const m of focus.methods) { const n = G.byId.get(`m:${m.id}`); if (n) place(clip(n.label, 34), n, 12, 400, 'fill-muted-foreground'); }
    } else if (zoomed >= 1.5) {
      const caps = G.all.filter((n) => n.kind === 'capability').sort((a, b) => b.degree - a.degree);
      for (const n of caps) { if (out.length > 140) break; place(clip(n.label, 32), n, 12, 500, 'fill-foreground'); }
      if (zoomed >= SHOW_IMPLS) for (const n of G.all.filter((x) => x.kind === 'method')) { if (out.length > 240) break; place(clip(n.label, 30), n, 11.5, 400, 'fill-muted-foreground'); }
    }
    return { out, pills };
  }, [view, px, G, focus, selected, zoomed, showGeneric, HEIGHT, toolsW]); // eslint-disable-line react-hooks/exhaustive-deps

  const maxCount = Math.max(1, ...G.bundles.map((b) => b.count));
  // Screen-space segments; an arrowhead only where the segment is long enough to carry one.
  const segs = (pairs: [string, string][]) => pairs.map(([a, b]) => {
    const p = G.byId.get(a), q = G.byId.get(b);
    if (!p || !q) return null;
    const s = scr(p), t = scr(q);
    const L = Math.hypot(t.x - s.x, t.y - s.y) || 1, back = q.kind === 'capability' ? 8 : 3;
    return { d: `M${s.x.toFixed(1)},${s.y.toFixed(1)}L${(t.x - ((t.x - s.x) / L) * back).toFixed(1)},${(t.y - ((t.y - s.y) / L) * back).toFixed(1)}`, long: L > 28 };
  }).filter(Boolean) as { d: string; long: boolean }[];
  const join = (xs: { d: string }[]) => xs.map((x) => x.d).join('');
  const R: Record<Kind, number> = { capability: 4.5, method: 2.6, implementation: 2, dataset: 3 };
  const selNode = selected ? G.byId.get(selected) : null;
  const btn = 'h-7 rounded-md border border-border bg-background px-2.5 text-[12.5px] text-foreground hover:bg-accent';

  return (
    <div ref={wrap} className="relative overflow-hidden rounded-md border border-border bg-background text-foreground" style={{ height: HEIGHT }}>
      <div ref={tools} className="absolute left-2 top-2 z-20 flex items-center gap-1">
        <button type="button" onClick={() => zoomBy(1 / 1.6)} title="Zoom in" className={`${btn} w-7 px-0`}>+</button>
        <button type="button" onClick={() => zoomBy(1.6)} title="Zoom out" className={`${btn} w-7 px-0`}>−</button>
        <button type="button" onClick={() => animateTo(focusView)} className={btn}>{focus ? 'Recenter' : 'Fit'}</button>
        {focus
          ? <button type="button" onClick={() => onSelect(null)} className={btn}>Whole graph</button>
          : <button type="button" onClick={() => setShowGeneric((v) => !v)} aria-pressed={showGeneric} title="Links into analyses that accept any series"
              className={`${btn} ${showGeneric ? 'bg-accent' : ''}`}>Any-series links</button>}
      </div>

      <svg ref={svgRef} width={px} height={HEIGHT} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="none"
        className={`block touch-none select-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`} shapeRendering="geometricPrecision"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => { onUp(); setHover(null); }}
        role="img" aria-label={selNode ? `Method graph, centred on ${selNode.label}` : 'The whole method graph by domain'}>
        {G.domains.map((d) => (
          <path key={d.id} d={d.path} className="fill-muted stroke-border" fillOpacity={focus ? 0.35 : 0.6}
            strokeWidth={1} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        ))}
        <path d={G.inner} fill="none" className="stroke-muted-foreground" strokeOpacity={focus ? 0.08 : 0.28} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {!showBundles && <path d={G.crossAll} fill="none" className="stroke-muted-foreground" strokeOpacity={focus ? 0.06 : 0.22} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {showMethods && <path d={G.tree} fill="none" className="stroke-muted-foreground" strokeOpacity={focus ? 0.08 : 0.25} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        <path d={G.fetchLines} fill="none" className="stroke-muted-foreground" strokeOpacity={focus ? 0.08 : 0.25} strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
        {G.all.map((n) => {
          if (n.kind === 'method' && !showMethods) return null;
          if (n.kind === 'dataset' && !showMethods && !focus?.lit.has(n.id)) return null;
          if (n.kind === 'implementation' && !showImpls && !(focus?.lit.has(n.id) && zoomed > 2.6)) return null;
          const sel = n.id === selected;
          const lit = focus?.lit.has(n.id);
          const r = (sel ? 6.5 : R[n.kind]) * k;
          const op = focus && !lit ? 0.2 : 1;
          const cls = sel ? 'fill-primary stroke-background'
            : n.kind === 'capability' ? `${lit ? 'fill-foreground' : 'fill-muted-foreground'} stroke-background cursor-pointer`
              : n.kind === 'method' ? 'fill-muted-foreground stroke-background'
                : 'fill-background stroke-muted-foreground';
          const common = { opacity: op, className: cls, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const,
            onMouseEnter: () => setHover(n), onMouseLeave: () => setHover(null),
            onClick: n.kind === 'capability' ? () => { if (!drag.current?.moved) onSelect(n.id); } : undefined };
          return n.kind === 'dataset'
            ? <rect key={n.id} x={n.x - r} y={n.y - r} width={2 * r} height={2 * r} {...common} />
            : <circle key={n.id} cx={n.x} cy={n.y} r={r} {...common} />;
        })}
        {selNode && <circle cx={selNode.x} cy={selNode.y} r={11 * k} fill="none" className="stroke-primary" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      </svg>

      {/* screen-space layer: bundles, highlighted links, labels */}
      <svg className="pointer-events-none absolute left-0 top-0 overflow-hidden" width={px} height={HEIGHT}>
        <defs>
          <marker id="ma-in" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0.5 L7,4 L0,7.5 z" className="fill-primary" />
          </marker>
          <marker id="ma-out" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0.5 L7,4 L0,7.5 z" className="fill-muted-foreground" />
          </marker>
        </defs>
        {showBundles && bundles.map((b) => {
          const l = bundleLine(b);
          const w = b.generic ? 1.2 : 1 + 4 * Math.sqrt(b.count / maxCount);
          return (
            <g key={`${b.a}|${b.b}|${b.generic}`}>
              <line {...l} className="stroke-muted-foreground" strokeOpacity={b.generic ? 0.55 : 0.45}
                strokeWidth={w} strokeDasharray={b.generic ? '4 3' : undefined} strokeLinecap="round" />
              {/* a wider invisible line to hover for the count */}
              <line {...l} stroke="transparent" strokeWidth={10} style={{ pointerEvents: 'stroke' }}>
                <title>{`${NAME[b.a] || b.a} and ${NAME[b.b] || b.b}: ${b.count} ${b.generic ? 'links into analyses that take any series' : 'links where the types name the same variable'}`}</title>
              </line>
            </g>
          );
        })}
        {showBundles && labels.pills.map((pl) => {
          const w = String(pl.count).length * 7 + 14;
          return (
            <g key={`pill:${pl.key}`}>
              <rect x={pl.x - w / 2} y={pl.y - 9} width={w} height={18} rx={9} className="fill-background stroke-border" strokeDasharray={pl.generic ? '3 2' : undefined} />
              <text x={pl.x} y={pl.y + 4} textAnchor="middle" fontSize={11.5} fontWeight={600} className={pl.generic ? 'fill-muted-foreground' : 'fill-foreground'}>{pl.count}</text>
            </g>
          );
        })}
        {focus && (() => {
          const uses = segs(focus.uses), taken = segs(focus.taken), tree = segs(focus.tree);
          return (
            <>
              <path d={join(uses.filter((s) => !s.long))} fill="none" className="stroke-muted-foreground" strokeWidth={1.2} strokeDasharray="4 3" />
              <path d={join(uses.filter((s) => s.long))} fill="none" className="stroke-muted-foreground" strokeWidth={1.2} strokeDasharray="4 3" markerEnd="url(#ma-out)" />
              <path d={join(tree)} fill="none" className="stroke-primary" strokeWidth={1.2} strokeOpacity={0.7} />
              <path d={join(taken.filter((s) => !s.long))} fill="none" className="stroke-primary" strokeWidth={1.8} strokeLinecap="round" />
              <path d={join(taken.filter((s) => s.long))} fill="none" className="stroke-primary" strokeWidth={1.8} strokeLinecap="round" markerEnd="url(#ma-in)" />
            </>
          );
        })()}
        {labels.out.map((l, i) => (
          <text key={i} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={l.size} fontWeight={l.weight}
            className={`${l.cls} stroke-background ${l.caps ? 'hc-caps' : ''}`} strokeWidth={3.5} paintOrder="stroke" strokeLinejoin="round">
            {l.text}
          </text>
        ))}
      </svg>

      {hover && !dragging && (
        <div className="pointer-events-none absolute z-30 max-w-xs rounded-md border border-border bg-background px-2.5 py-1.5 text-sm shadow-sm"
          style={{ left: Math.min(pointer.x + 14, px - 260), top: Math.min(pointer.y + 14, HEIGHT - 64) }}>
          <div className="hc-caps text-[11px] text-muted-foreground">{hover.kind}{hover.kind === 'capability' ? ` · ${NAME[hover.domain] || hover.domain}` : ''}</div>
          <div className="text-foreground">{hover.label}</div>
          {hover.kind === 'capability' && <div className="font-mono text-xs text-muted-foreground">{hover.id}</div>}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-2 left-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-background/90 px-2 py-1 text-[11.5px] text-muted-foreground">
        {focus ? (
          <>
            <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" className="stroke-primary" strokeWidth="1.8" /></svg>Takes input from</span>
            <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" className="stroke-muted-foreground" strokeWidth="1.2" strokeDasharray="4 3" /></svg>Used by</span>
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" className="stroke-muted-foreground" strokeWidth="2.5" /></svg>Same variable</span>
            <span className="flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" className="stroke-muted-foreground" strokeWidth="1.2" strokeDasharray="4 3" /></svg>Any series</span>
            <span>Scroll to zoom · drag to pan · click a capability</span>
          </>
        )}
      </div>
    </div>
  );
}
