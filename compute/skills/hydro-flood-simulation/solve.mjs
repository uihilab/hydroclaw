// FluxCell second-order MUSCL-Hancock/HLLC shallow-water solver (CPU f64 reference, vendored in
// fluxcell/) driven by run.py. Reads <dir>/config.json and <dir>/bed.f32 (row 0 = south edge),
// steps the model, and writes depth frames, the maximum depth, the arrival time and a run record.
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { MusclReferenceSolver } = await import(pathToFileURL(path.join(ROOT, 'fluxcell', 'muscl-reference.mjs')).href);
const { ReferenceSolver } = await import(pathToFileURL(path.join(ROOT, 'fluxcell', 'reference.mjs')).href);

const dir = process.argv[2];
const c = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
const buf = fs.readFileSync(path.join(dir, 'bed.f32'));
const bed = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const n = c.width * c.height, cellArea = c.dx * c.dy;
if (bed.length !== n) throw new Error(`bed has ${bed.length} cells, expected ${n}`);
const solid = Uint8Array.from(c.solid ?? new Array(n).fill(0));

const Solver = c.scheme === 'rusanov' ? ReferenceSolver : MusclReferenceSolver;
const solver = new Solver(
  { width: c.width, height: c.height, dx: c.dx, dy: c.dy, rain: c.rain_m_s || 0,
    boundaryX: c.boundary, boundaryY: c.boundary, hydrographs: c.hydrographs?.length ? c.hydrographs : undefined },
  { state: new Float64Array(4 * n), bed: Float64Array.from(bed, (z, i) => (solid[i] ? 0 : z)),
    manning: new Float64Array(n).fill(c.manning), solid },
);

// Point inflows: discharge Q(t) (m³/s) spread evenly over the source cells, held over each update interval.
const interp = (s, t) => {
  if (t <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) if (t <= s[i][0]) { const [t0, q0] = s[i - 1], [t1, q1] = s[i]; return q0 + (q1 - q0) * (t - t0) / (t1 - t0); }
  return s[s.length - 1][1];
};
const sources = c.sources || [];

const rainSeries = c.rain_series || null;
const rainAt = (t) => (rainSeries ? interp(rainSeries, t) : 0);
let lastRain = null;
let openCells = null;
const forcing = (t0, t1, cellArea, solidMask, n) => {
  const r = rainSeries ? 0.5 * (rainAt(t0) + rainAt(t1)) : 0;
  const inflowRate = new Map();
  for (const s of sources) {
    const q = 0.5 * (interp(s.series, t0) + interp(s.series, t1));
    for (const k of s.cells) inflowRate.set(k, (inflowRate.get(k) || 0) + q / (s.cells.length * cellArea));
  }
  if (rainSeries && r !== lastRain) {
    if (!openCells) { const o = []; for (let i = 0; i < n; i++) if (!solidMask[i]) o.push(i); openCells = Int32Array.from(o); }
    const rates = new Float32Array(openCells.length).fill(r);
    for (let j = 0; j < openCells.length; j++) { const add = inflowRate.get(openCells[j]); if (add) rates[j] += add; }
    lastRain = r;
    return [openCells, rates, r];
  }
  if (!inflowRate.size) return null;
  const idx = [...inflowRate.keys()];
  return [idx, idx.map((k) => r + inflowRate.get(k)), r];
};
let rainVolume = 0;
const setInflow = (t0, t1) => {
  const f = forcing(t0, t1, cellArea, solid, n);
  if (f) solver.setSources(f[0], f[1]);
  if (rainSeries) rainVolume += 0.5 * (rainAt(t0) + rainAt(t1)) * (t1 - t0) * cellArea * (n - solid.reduce((a, b) => a + b, 0));
};

// maxima over the run, per cell: depth, speed and depth x speed (for flood hazard)
const maxDepth = new Float32Array(n), arrival = new Float32Array(n).fill(NaN), maxSpeed = new Float32Array(n), maxDV = new Float32Array(n);
const frames = fs.openSync(path.join(dir, 'frames.f32'), 'w');
const record = [], thr = c.depth_threshold_m, started = Date.now();
let steps = 0;
const frame = () => {
  const s = solver.state, d = new Float32Array(n);
  let vol = 0, wet = 0, vmax = 0;
  for (let i = 0; i < n; i++) {
    const h = s[4 * i]; d[i] = h; vol += h * cellArea;
    if (h > thr) { wet++; vmax = Math.max(vmax, Math.hypot(s[4 * i + 1], s[4 * i + 2]) / h); }
  }
  fs.writeSync(frames, Buffer.from(d.buffer));
  record.push({ time_s: solver.time, volume_m3: vol, flooded_area_km2: wet * cellArea / 1e6,
    max_depth_m: d.reduce((a, b) => Math.max(a, b), 0), max_speed_m_s: vmax,
    source_volume_m3: solver.sourceVolume, boundary_outflow_m3: solver.boundaryOutflow, steps });
};

frame();
const update = Math.min(c.frame_s, c.update_s);
while (solver.time < c.duration_s - 1e-9) {
  const nextFrame = Math.min(c.duration_s, (Math.floor(solver.time / c.frame_s + 1e-9) + 1) * c.frame_s);
  while (solver.time < nextFrame - 1e-9) {
    const t1 = Math.min(nextFrame, solver.time + update);
    setInflow(solver.time, t1);
    while (solver.time < t1 - 1e-9) {
      solver.step(t1 - solver.time); steps++;
      const s = solver.state;
      for (let i = 0; i < n; i++) {
        const h = s[4 * i];
        if (h > maxDepth[i]) maxDepth[i] = h;
        if (h > thr && Number.isNaN(arrival[i])) arrival[i] = solver.time;
        if (h > thr) { const v = Math.hypot(s[4 * i + 1], s[4 * i + 2]) / h; if (v > maxSpeed[i]) maxSpeed[i] = v; if (h * v > maxDV[i]) maxDV[i] = h * v; }
      }
      if (steps > c.max_steps) throw new Error(`stopped after ${c.max_steps} steps at t = ${solver.time.toFixed(0)} s; coarsen the grid or shorten the run`);
    }
  }
  frame();
  process.stderr.write(`t = ${(solver.time / 3600).toFixed(2)} h, ${steps} steps\n`);
}
fs.closeSync(frames);
fs.writeFileSync(path.join(dir, 'max_depth.f32'), Buffer.from(maxDepth.buffer));
fs.writeFileSync(path.join(dir, 'arrival_s.f32'), Buffer.from(arrival.buffer));
fs.writeFileSync(path.join(dir, 'max_speed.f32'), Buffer.from(maxSpeed.buffer));
fs.writeFileSync(path.join(dir, 'max_dv.f32'), Buffer.from(maxDV.buffer));
const last = record[record.length - 1];
if (!rainSeries) rainVolume = (c.rain_m_s || 0) * c.duration_s * cellArea * (n - solid.reduce((a, b) => a + b, 0));
fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({
  frames: record, steps, wall_seconds: (Date.now() - started) / 1000, scheme: Solver.name,
  counters: solver.counters ?? null, rain_volume_m3: rainVolume,
  // closure: stored = sources (incl. rain) - outflow; the residual is the solver's mass error
  mass_error_m3: last.volume_m3 - (last.source_volume_m3 - last.boundary_outflow_m3),
}));
