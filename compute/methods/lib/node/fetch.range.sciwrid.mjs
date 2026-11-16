// Range-first remote reads with SciWrid-Toolkit (WebAssembly GRIB2, NetCDF4/HDF5, Zarr v2, COG in Node).
// One script, two modes (the entry mode):
//   grid          fetch.grid.subset: a bbox grid of one variable from a GRIB2 (messages chosen from the
//                 .idx sidecar, HTTP Range), NetCDF4/HDF5 (only the chunks under the bbox, from
//                 openChunkMap) or COG (SciWrid reads the header and the tiles under the bbox) URL.
//   nwm_forecast  fetch.nwm.forecast: NWM channel_rt streamflow for feature ids, by HDF5 chunk.
// Every HTTP read is counted; a request estimated above max_gb (default 2) stops unless confirm_large.
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const MODE = __MODE__ || 'grid';
const p = inputs();
let SW;
try {
  const root = path.resolve(path.dirname(process.argv[1] || '.'), '..', '..', '..');
  SW = await import(pathToFileURL(path.join(root, 'node_modules', 'sciwrid-toolkit', 'dist', 'index.js')).href);
} catch {
  try { SW = await import('sciwrid-toolkit'); } catch (e) { fail(`sciwrid-toolkit is not installed (npm install git+https://github.com/uihilab/SciWrid-Toolkit.git): ${e.message}`); }
}

// count every byte fetched, SciWrid's own reads included
let BYTES = 0; let REQS = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const r = await realFetch(url, init);
  const b = new Uint8Array(await r.arrayBuffer());
  BYTES += b.length; REQS += 1;
  return new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers });
};
const record = (est) => ({ bytes_read: BYTES, mb_read: Math.round(BYTES / 1e3) / 1e3, range_requests: REQS, ...(est != null ? { bytes_estimated: Math.round(est) } : {}) });
const GB = 1024 ** 3;
function guard(est, what, narrow) {
  const max = Number(p.max_gb || 2);
  const ok = p.confirm_large === true || String(p.confirm_large).toLowerCase() === 'true';
  if (est > max * GB && !ok) fail(`${what}: the selection is about ${(est / GB).toFixed(3)} GB (${Math.round(est).toLocaleString('en-US')} bytes, from chunk sizes and the selection), above the ${max} GB limit. Narrow it (${narrow}), or pass confirm_large: true (or a larger max_gb) to read it.`);
  emit({ type: 'progress', message: `${what}: reading about ${(est / 1e6).toFixed(1)} MB` });
}
const https = (u) => String(u).replace(/^s3:\/\/([^/]+)\//, 'https://$1.s3.amazonaws.com/').replace(/^gs:\/\//, 'https://storage.googleapis.com/');
const lst = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : String(v).split(',').map((x) => x.trim()).filter(Boolean));
async function range(url, a, b) {
  const r = await fetch(url, { headers: { Range: `bytes=${a}-${b ?? ''}` } });
  if (!r.ok) fail(`HTTP ${r.status} reading ${url} bytes ${a}-${b ?? ''}`);
  return new Uint8Array(await r.arrayBuffer());
}
async function head(url) {
  const r = await realFetch(url, { method: 'HEAD' });
  return Number(r.headers.get('content-length') || 0);
}

// Chunks of one NetCDF4/HDF5 variable over an index box: box[axis] = [lo, hi] (inclusive). Returns a
// Float64Array in C order over the box, plus the stored bytes read.
async function readBox(url, map, box) {
  const { meta, refs } = map;
  const cs = meta.chunkShape; const rank = cs.length;
  const dims = box.map(([a, b]) => b - a + 1);
  // cells of chunks the file never wrote stay missing (NaN)
  const outArr = new Float64Array(dims.reduce((x, y) => x * y, 1));
  for (let i = 0; i < outArr.length; i += 1) outArr[i] = Number.NaN;
  const cr = box.map(([a, b], k) => [Math.floor(a / cs[k]), Math.floor(b / cs[k])]);
  const combos = [[]];
  for (const [a, b] of cr) { const next = []; for (const c of combos) for (let i = a; i <= b; i += 1) next.push([...c, i]); combos.splice(0, combos.length, ...next); }
  const cstride = cs.map((_, k) => cs.slice(k + 1).reduce((x, y) => x * y, 1));
  const ostride = dims.map((_, k) => dims.slice(k + 1).reduce((x, y) => x * y, 1));
  for (const c of combos) {
    const ref = refs.get(c.join(','));
    if (!ref) continue;
    const raw = await range(url, ref.address, ref.address + ref.size - 1);
    const arr = await SW.decodeChunkBytes(raw, { filters: meta.filters, dtype: meta.dtype, filterMask: ref.filterMask });
    const lo = c.map((ci, k) => Math.max(box[k][0], ci * cs[k]));
    const hi = c.map((ci, k) => Math.min(box[k][1], ci * cs[k] + cs[k] - 1));
    const idx = lo.slice();
    for (;;) {
      let ci = 0; let oi = 0;
      for (let k = 0; k < rank; k += 1) { ci += (idx[k] - c[k] * cs[k]) * cstride[k]; oi += (idx[k] - box[k][0]) * ostride[k]; }
      const v = Number(arr[ci]);
      outArr[oi] = meta.fillValue != null && v === Number(meta.fillValue) ? NaN : v;
      let k = rank - 1;
      while (k >= 0 && idx[k] === hi[k]) { idx[k] = lo[k]; k -= 1; }
      if (k < 0) break;
      idx[k] += 1;
    }
  }
  return outArr;
}
function boxBytes(map, box) {
  const cs = map.meta.chunkShape; let total = 0;
  const cr = box.map(([a, b], k) => [Math.floor(a / cs[k]), Math.floor(b / cs[k])]);
  for (const [key, ref] of map.refs) {
    const c = key.split(',').map(Number);
    if (c.every((ci, k) => ci >= cr[k][0] && ci <= cr[k][1])) total += ref.size;
  }
  return total;
}

if (MODE === 'nwm_forecast') {
  const rng = String(p.range || 'short_range');
  if (!['short_range', 'medium_range'].includes(rng)) fail("range must be 'short_range' or 'medium_range'");
  const ids = lst(p.feature_id).map(Number);
  if (!ids.length) fail('Give feature_id (NWM reach ids); USGS sites are mapped to feature ids by the Python implementation');
  const folder = rng === 'short_range' ? 'short_range' : 'medium_range_mem1';
  const tag = rng === 'short_range' ? 'short_range.channel_rt' : 'medium_range.channel_rt_1';
  const B = 'https://noaa-nwm-pds.s3.amazonaws.com';
  const list = async (prefix) => {
    const xml = await (await realFetch(`${B}/?list-type=2&prefix=${encodeURIComponent(prefix)}`)).text();
    return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]);
  };
  const full = rng === 'short_range' ? 18 : 240;
  const leadsOf = (keys) => keys.map((k) => [Number((k.match(/\.f(\d{3})\.conus\.nc$/) || [])[1]), k]).filter(([l]) => l).sort((a, b) => a[0] - b[0]);
  let files = []; let cycle = null;
  if (p.cycle) {
    const c = new Date(String(p.cycle).length <= 13 ? `${p.cycle}:00:00Z` : p.cycle);
    const day = c.toISOString().slice(0, 10).replace(/-/g, ''); const hh = String(c.getUTCHours()).padStart(2, '0');
    files = leadsOf(await list(`nwm.${day}/${folder}/nwm.t${hh}z.${tag}.`)); cycle = `${day}${hh}`;
  } else {
    for (let back = 0; back < 3 && !files.length; back += 1) {
      const day = new Date(Date.now() + 864e5 - back * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
      for (let h = 23; h >= 0; h -= 1) {
        const hh = String(h).padStart(2, '0');
        const f = leadsOf(await list(`nwm.${day}/${folder}/nwm.t${hh}z.${tag}.`));
        if (f.length && f[f.length - 1][0] >= full) { files = f; cycle = `${day}${hh}`; break; }
      }
    }
  }
  if (!files.length) fail(`No ${rng} channel_rt files found in s3://noaa-nwm-pds for ${p.cycle || 'the last days'}`);
  if (p.max_lead_hours) files = files.filter(([l]) => l <= Number(p.max_lead_hours));
  const url0 = `${B}/${files[0][1]}`;
  const fmap = await SW.openChunkMap(url0, { variable: 'feature_id' });
  if (!fmap) fail('SciWrid could not index feature_id in the NWM file (openChunkMap returned null); use fetch.nwm.forecast@python:h5py');
  const fid = await readBox(url0, fmap, [[0, fmap.meta.shape[0] - 1]]);
  const pos = ids.map((i) => fid.indexOf(i));
  const missing = ids.filter((_, k) => pos[k] < 0);
  const want = ids.map((id, k) => [id, pos[k]]).filter(([, q]) => q >= 0);
  if (!want.length) fail(`No requested feature_id is in the NWM channel network: ${missing.join(', ')}`);
  const smap0 = await SW.openChunkMap(url0, { variable: 'streamflow' });
  if (!smap0) fail('SciWrid could not index streamflow in the NWM file; use fetch.nwm.forecast@python:h5py');
  const per = want.reduce((s, [, q]) => s + boxBytes(smap0, [[q, q]]), 0);
  guard(per * files.length, `NWM ${rng} forecast`, 'fewer lead hours (max_lead_hours) or fewer feature ids');
  const scale = Number(p.scale_factor || 0.01); // NWM v3 channel_rt streamflow: int32, scale_factor 0.01
  const rows = new Map(want.map(([id]) => [id, []]));
  const t0 = Date.UTC(+cycle.slice(0, 4), +cycle.slice(4, 6) - 1, +cycle.slice(6, 8), +cycle.slice(8, 10));
  for (const [lead, key] of files) {
    const url = `${B}/${key}`;
    const smap = key === files[0][1] ? smap0 : await SW.openChunkMap(url, { variable: 'streamflow' });
    for (const [id, q] of want) {
      const v = (await readBox(url, smap, [[q, q]]))[0] * scale;
      rows.get(id).push(`${new Date(t0 + lead * 36e5).toISOString().slice(0, 19)}Z,${lead},${Number.isFinite(v) ? +v.toFixed(3) : ''}`);
    }
  }
  const outs = [];
  for (const [id, r] of rows) {
    const file = out(`nwm_${rng}_${cycle}_${id}.csv`);
    fs.writeFileSync(file, `datetime,lead_hours,discharge\n${r.join('\n')}\n`);
    outs.push({ file, feature_id: id, leads: r.length });
  }
  complete({ output_file: outs[0].file, files: outs, missing_feature_ids: missing, range: rng, reference_time: `${cycle.slice(0, 4)}-${cycle.slice(4, 6)}-${cycle.slice(6, 8)}T${cycle.slice(8)}:00Z`, units: 'm3 s-1', time_zone: 'UTC', source: `NOAA NWM operational ${rng} channel_rt, s3://noaa-nwm-pds (SciWrid-Toolkit)`, ...record(per * files.length) });
}

// ---- grid mode (fetch.grid.subset)
const url = https(p.url || '');
if (!url) fail('url is required (https://, s3:// or gs:// GRIB2, NetCDF4/HDF5 or COG/GeoTIFF)');
const bbox = lst(p.bbox).map(Number);
if (bbox.length !== 4) fail('bbox [west, south, east, north] is required');
const [w, s, e, n] = bbox;
const u = url.toLowerCase();
const fmt = String(p.format || (/\.(grib2|grb2|grib|grb)$|pgrb2|\.grib2\./.test(u) ? 'grib2' : /\.(tif|tiff)$/.test(u) ? 'cog' : /\.(nc|nc4|h5|hdf5)$/.test(u) ? 'netcdf' : /\.zarr\/?$/.test(u) ? 'zarr' : '')).toLowerCase();
if (fmt === 'zarr') fail('Remote Zarr stores are not read by SciWrid-Toolkit (it reads zipped or local Zarr); use fetch.grid.subset@python:xarray');
if (!['grib2', 'cog', 'netcdf'].includes(fmt)) fail(`Cannot tell the format of ${url}; pass format: grib2 | netcdf | cog`);
let variable = lst(p.variables || p.variable)[0];
let est = 0; let grid = null; let note = {};
const resample = async (src, meta) => {
  const v = meta.variables.find((x) => x.name === variable) || (variable ? null : meta.variables[0]);
  if (!v) fail(`${variable} is not in ${url}; variables: ${meta.variables.map((x) => x.name).join(', ')}`);
  variable = v.name;
  const mb = meta.bbox || [w, s, e, n]; const nx = v.nx || v.width || meta.nx || 256; const ny = v.ny || v.height || meta.ny || 256;
  const dx = (mb[2] - mb[0]) / nx; const dy = (mb[3] - mb[1]) / ny;
  const width = Number(p.width) || Math.max(1, Math.round((e - w) / (dx || 0.01)));
  const height = Number(p.height) || Math.max(1, Math.round((n - s) / (dy || 0.01)));
  return SW.extractGrid(src, { variable, bbox: [w, s, e, n], width, height, workers: 0, ...(p.date ? { date: p.date } : { time: Number(p.time || 0) }) });
};
if (fmt === 'grib2') {
  const idx = new TextDecoder().decode(await range(`${url}.idx`, 0));
  const rows = idx.split(/\r?\n/).map((l) => l.split(':')).filter((x) => x.length > 3 && /^\d+$/.test(x[1])).map((x) => ({ start: +x[1], field: x.slice(3).join(':') }));
  rows.forEach((r, k) => { r.end = k + 1 < rows.length ? rows[k + 1].start - 1 : null; });
  const re = new RegExp(p.match || (variable ? `^${variable}:` : '.'));
  const pick = rows.filter((r) => re.test(r.field));
  if (!pick.length) fail(`No message in ${url} matches ${re}`);
  if (pick[pick.length - 1].end == null) pick[pick.length - 1].end = (await head(url)) - 1;
  est = pick.reduce((t, r) => t + r.end - r.start + 1, 0);
  guard(est, 'GRIB2 subset', 'fewer variables, levels or files');
  const parts = []; for (const r of pick) parts.push(await range(url, r.start, r.end));
  const bytes = new Uint8Array(parts.reduce((t, x) => t + x.length, 0)); let o = 0; for (const x of parts) { bytes.set(x, o); o += x.length; }
  note.messages = pick.map((r) => r.field);
  const meta = await SW.scan(bytes);
  if (variable && !meta.variables.some((x) => x.name === variable)) variable = meta.variables[0]?.name;
  grid = await resample(bytes, meta);
} else if (fmt === 'cog') {
  const meta = await SW.scan(url);
  grid = await resample(url, meta);
  est = grid.width * grid.height * 4;
} else {
  const map = variable ? await SW.openChunkMap(url, { variable }) : null;
  if (map && map.meta.lats && map.meta.lons) {
    const { meta } = map; const la = meta.latAxis; const lo = meta.lonAxis;
    const lons = Array.from(meta.lons, (x) => (Math.max(...meta.lons) > 180 && x > 180 ? x - 360 : x));
    const lats = Array.from(meta.lats);
    const inR = (arr, a, b) => arr.map((x, i) => (x >= a && x <= b ? i : -1)).filter((i) => i >= 0);
    const yi = inR(lats, s, n); const xi = inR(lons, w, e);
    if (!yi.length || !xi.length) fail(`bbox ${bbox} has no ${variable} cells`);
    const t = Number(p.time || 0);
    const box = meta.shape.map((_, k) => (k === la ? [Math.min(...yi), Math.max(...yi)] : k === lo ? [Math.min(...xi), Math.max(...xi)] : [t, t]));
    est = boxBytes(map, box);
    guard(est, 'NetCDF4 subset', 'a smaller bbox or one time step');
    const vals = await readBox(url, map, box);
    const H = box[la][1] - box[la][0] + 1; const W = box[lo][1] - box[lo][0] + 1;
    const data = new Float32Array(W * H);
    const north = lats[box[la][1]] > lats[box[la][0]];
    for (let r = 0; r < H; r += 1) for (let c = 0; c < W; c += 1) {
      const src = la < lo ? r * W + c : c * H + r;
      data[(north ? H - 1 - r : r) * W + c] = vals[src];
    }
    const dy = Math.abs(lats[1] - lats[0]) || 0; const dx = Math.abs(lons[1] - lons[0]) || 0;
    const ys = yi.map((i) => lats[i]); const xs = xi.map((i) => lons[i]);
    grid = { data, width: W, height: H, bbox: [Math.min(...xs) - dx / 2, Math.min(...ys) - dy / 2, Math.max(...xs) + dx / 2, Math.max(...ys) + dy / 2], variable, units: meta.units, time: t };
  } else {
    est = await head(url);
    guard(est, 'NetCDF subset (no chunk index: whole file)', 'a smaller file, or the Python implementation, which reads HDF5 chunks by range');
    const meta = await SW.scan(url);
    grid = await resample(url, meta);
    note.whole_file = true;
  }
}
const tif = out(p.output_name || `grid_subset_${variable || 'band'}.tif`);
fs.writeFileSync(tif, await SW.gridToGeoTIFF(grid));
const finite = Array.from(grid.data).filter(Number.isFinite);
complete({ output_file: tif, format: fmt, variable: grid.variable || variable, units: grid.units, width: grid.width, height: grid.height, bbox: grid.bbox, cells_valid: finite.length, mean: finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : null, ...note, ...record(est) });
