#!/usr/bin/env python3
"""
hydro-flood-simulation/run.py
Dynamic 2-D flood simulation on a DEM with FluxCell (second-order MUSCL-Hancock/HLLC
shallow-water solver; the f64 CPU reference vendored in fluxcell/, run by solve.mjs).

Forcing comes only from the inputs: an inflow hydrograph at a point (a CSV with a
date/time column and a discharge column) and/or a uniform rainfall rate. Nothing is
generated when they are missing; the skill fails.

Params (SKILL_PARAM_*):
  DEM (or PATH)       GeoTIFF of bed elevation in metres (required), e.g. from geo.fetch.3dep
  INFLOW (or FILE)    CSV hydrograph (date/time column + discharge column)
  INFLOW_LON, INFLOW_LAT   where the inflow enters (required with INFLOW)
  FLOW_COL            discharge column (default: the single numeric column)
  FLOW_UNITS          cfs or m3/s; read from a _cfs / _cms / _m3s column suffix when absent
  START, END          window of the hydrograph to simulate (ISO dates)
  TIME_SCALE          compress the hydrograph time axis by this factor (default 1, i.e. real time)
  RAIN_MM_HR          uniform rainfall rate over the domain
  DURATION_HOURS      simulated time (default: hydrograph length; required for rain only)
  MANNING             Manning n, s m^-1/3 (default 0.035, reported as an assumption)
  MAX_CELLS           DEM is averaged to at most this many cells (default 40000)
  FRAME_MINUTES       interval between saved depth frames (default 15)
  DEPTH_THRESHOLD_M   depth counted as flooded (default 0.05)
  BOUNDARY            outflow | wall | open for all edges (default outflow)
  SCHEME              muscl (default) | rusanov
  BACKEND             auto (default: GPU via WebGPU, CPU reference when no adapter) | gpu | cpu
  OUTPUT_DIR          default Analysis/outputs/flood_simulation
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
import hydroclaw  # noqa: E402,F401  (figure rules on save)
from hydroclaw import complete, emit, fail  # noqa: E402

HERE = Path(__file__).resolve().parent


def param(name, default=None, cast=str):
    v = os.environ.get(f'SKILL_PARAM_{name}')
    if v is None or v == '':
        return default
    try:
        return cast(v)
    except ValueError:
        fail(f'{name.lower()} must be a {cast.__name__}, got {v!r}')


def read_dem(path, max_cells):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.vrt import WarpedVRT
    from pyproj import CRS
    from pyproj.aoi import AreaOfInterest
    from pyproj.database import query_utm_crs_info

    src = rasterio.open(path)
    ds = src
    if src.crs is None:
        fail('the DEM has no coordinate reference system')
    if CRS(src.crs).is_geographic:
        # cell sizes must be metres: warp to the UTM zone of the tile
        b = rasterio.warp.transform_bounds(src.crs, 'EPSG:4326', *src.bounds)
        utm = query_utm_crs_info(datum_name='WGS 84', area_of_interest=AreaOfInterest(*b))[0]
        ds = WarpedVRT(src, crs=f'EPSG:{utm.code}', resampling=Resampling.bilinear)
    factor = max(1, int(np.ceil(np.sqrt(ds.width * ds.height / max_cells))))
    w, h = ds.width // factor, ds.height // factor
    z = ds.read(1, out_shape=(h, w), resampling=Resampling.average, masked=True).astype('float64')
    transform = ds.transform * ds.transform.scale(ds.width / w, ds.height / h)
    crs = ds.crs
    return z, transform, crs, factor


def hydrograph(path, col, units, start, end, scale):
    import pandas as pd
    d = pd.read_csv(path)
    tc = next((c for c in d.columns if c.lower() in ('date', 'datetime', 'time', 'timestamp', 'datetime_utc')), None)
    if tc is None:
        fail(f'inflow has no date/time column (columns: {", ".join(d.columns)})')
    d[tc] = pd.to_datetime(d[tc], utc=True, errors='coerce')
    note = None
    if 'value' in d.columns and 'unit' in d.columns and (col is None or col not in d.columns):
        # long table from the observation fetches: one value column, its units in a unit column
        if 'parameter_code' in d.columns:
            d = d[d['parameter_code'].astype(str).str.lstrip('0') == '60']
        elif 'variable' in d.columns:
            d = d[d['variable'].astype(str).str.lower() == 'discharge']
        found = {str(u).strip().lower() for u in d['unit'].dropna().unique()}
        known = {'m^3/s': 'm3/s', 'm3/s': 'm3/s', 'cms': 'm3/s', 'ft^3/s': 'cfs', 'ft3/s': 'cfs', 'cfs': 'cfs'}
        if len(found) != 1 or next(iter(found)) not in known:
            fail(f'inflow discharge has units {sorted(found)}; expected one of m^3/s or ft^3/s')
        data_units = known[next(iter(found))]
        if units and known.get(str(units).lower(), units) != data_units:
            note = f'inflow read from the value column in {data_units} (its unit column), not {col or ""} {units or ""}'.strip()
        col, units = 'value', data_units
    num = [c for c in d.columns if c != tc and pd.api.types.is_numeric_dtype(d[c])]
    if col is None:
        if len(num) != 1:
            fail(f'inflow has {len(num)} numeric columns ({", ".join(num)}); give flow_col')
        col = num[0]
    if col not in d.columns:
        fail(f'inflow has no column {col!r}')
    if units is None:
        low = col.lower()
        units = 'cfs' if low.endswith('_cfs') else 'm3/s' if low.endswith(('_cms', '_m3s', '_m3_s')) else None
    units = {'cms': 'm3/s', 'm3s': 'm3/s', 'm^3/s': 'm3/s', 'm3 s-1': 'm3/s', 'ft3/s': 'cfs'}.get(str(units).lower(), units) if units else units
    if units not in ('cfs', 'm3/s'):
        fail(f'cannot tell the units of {col!r}; give flow_units (cfs or m3/s)')
    d = d.dropna(subset=[tc, col]).sort_values(tc)
    if start:
        d = d[d[tc] >= pd.Timestamp(start, tz='UTC')]
    if end:
        d = d[d[tc] <= pd.Timestamp(end, tz='UTC')]
    if len(d) < 2:
        fail('the inflow window holds fewer than two values')
    q = d[col].to_numpy(float) * (0.028316846592 if units == 'cfs' else 1.0)
    t = (d[tc] - d[tc].iloc[0]).dt.total_seconds().to_numpy() / scale
    return [[float(a), float(b)] for a, b in zip(t, q)], col, units, str(d[tc].iloc[0]), str(d[tc].iloc[-1]), note


def main():
    dem_path = param('DEM') or param('PATH')
    if not dem_path:
        fail('dem (a GeoTIFF of bed elevation) is required')
    inflow, rain = param('INFLOW') or param('FILE'), param('RAIN_MM_HR', 0.0, float)
    if not inflow and not rain:
        fail('give an inflow hydrograph (inflow, inflow_lon, inflow_lat) and/or rain_mm_hr; nothing is assumed')
    manning = param('MANNING', 0.035, float)
    max_cells = param('MAX_CELLS', 40000, int)
    frame_min = param('FRAME_MINUTES', 15.0, float)
    thr = param('DEPTH_THRESHOLD_M', 0.05, float)
    boundary = param('BOUNDARY', 'outflow')
    scale = param('TIME_SCALE', 1.0, float)
    outdir = Path(param('OUTPUT_DIR', 'Analysis/outputs/flood_simulation'))
    outdir.mkdir(parents=True, exist_ok=True)

    z, transform, crs, factor = read_dem(dem_path, max_cells)
    dx, dy = abs(transform.a), abs(transform.e)
    mask = np.ma.getmaskarray(z) | ~np.isfinite(z.filled(np.nan))
    if mask.all():
        fail('the DEM has no valid cells')
    # No-data cells are solid walls in the solver. Trim edge rows and columns that hold no-data until
    # the domain's edges are valid terrain, so water leaves through the open boundary instead of
    # ponding against the DEM's footprint (a geographic box reprojected to a projected grid is slanted).
    r0, r1, c0, c1 = 0, mask.shape[0], 0, mask.shape[1]
    while r1 - r0 > 10 and c1 - c0 > 10:
        sub = mask[r0:r1, c0:c1]
        edges = {'top': sub[0].mean(), 'bottom': sub[-1].mean(), 'left': sub[:, 0].mean(), 'right': sub[:, -1].mean()}
        side = max(edges, key=edges.get)
        if edges[side] == 0:
            break
        if side == 'top': r0 += 1
        elif side == 'bottom': r1 -= 1
        elif side == 'left': c0 += 1
        else: c1 -= 1
    trimmed = mask.size - (r1 - r0) * (c1 - c0)
    if r1 - r0 <= 10 or c1 - c0 <= 10:
        fail('the DEM has too few valid cells for a rectangular domain')
    from rasterio.transform import Affine
    z, mask = z[r0:r1, c0:c1], mask[r0:r1, c0:c1]
    transform = transform * Affine.translation(c0, r0)
    h, w = z.shape
    bed = np.where(mask, np.nan, z.filled(np.nan))
    # FluxCell grids are row-major with row 0 at the south edge; rasters have row 0 at the north
    to_fc = lambda a: np.flipud(a)  # noqa: E731

    cfg = {'width': w, 'height': h, 'dx': dx, 'dy': dy, 'manning': manning, 'boundary': boundary,
           'scheme': param('SCHEME', 'muscl'), 'depth_threshold_m': thr, 'rain_m_s': rain / 1000 / 3600,
           'update_s': 60.0, 'max_steps': param('MAX_STEPS', 2_000_000, int)}
    record = {'dem': dem_path, 'grid': f'{w} x {h} cells', 'cell_size_m': [round(dx, 2), round(dy, 2)],
              'dem_average_factor': factor, 'crs': str(crs), 'manning_n': manning, 'boundary': boundary,
              'edge_cells_trimmed': int(trimmed), 'interior_nodata_cells': int(mask.sum()),
              'rain_mm_hr': rain or None}
    duration = param('DURATION_HOURS', None, float)
    if inflow:
        lon, lat = param('INFLOW_LON', None, float), param('INFLOW_LAT', None, float)
        if lon is None or lat is None:
            fail('inflow_lon and inflow_lat give where the inflow enters')
        series, col, units, t0, t1, note = hydrograph(inflow, param('FLOW_COL'), param('FLOW_UNITS'), param('START'), param('END'), scale)
        from pyproj import Transformer
        x, y = Transformer.from_crs('EPSG:4326', crs, always_xy=True).transform(lon, lat)
        col_i, row_i = ~transform * (x, y)
        col_i, row_i = int(col_i), int(row_i)
        if not (0 <= col_i < w and 0 <= row_i < h):
            fail(f'the inflow point ({lon}, {lat}) is outside the DEM')
        # enter at the lowest valid cell within 3 cells of the point (the channel), over a 3 x 3 patch
        r0, r1, c0, c1 = max(0, row_i - 3), min(h, row_i + 4), max(0, col_i - 3), min(w, col_i + 4)
        win = np.where(mask[r0:r1, c0:c1], np.inf, bed[r0:r1, c0:c1])
        rr, cc = np.unravel_index(np.argmin(win), win.shape)
        rr, cc = rr + r0, cc + c0
        cells = [(h - 1 - r) * w + c for r in range(max(0, rr - 1), min(h, rr + 2)) for c in range(max(0, cc - 1), min(w, cc + 2)) if not mask[r, c]]
        cfg['sources'] = [{'cells': cells, 'series': series}]
        duration = duration or series[-1][0] / 3600
        record.update(inflow=inflow, inflow_column=col, inflow_units=units, inflow_window=[t0, t1], time_scale=scale,
                      inflow_cell_elevation_m=round(float(bed[rr, cc]), 2), peak_inflow_m3s=max(q for _, q in series))
        if note:
            record['inflow_note'] = note
    if not duration:
        fail('duration_hours is required for a rainfall-only run')
    cfg['duration_s'] = duration * 3600
    cfg['frame_s'] = frame_min * 60
    cfg['solid'] = to_fc(mask).astype(np.uint8).ravel().tolist()

    work = Path(tempfile.mkdtemp(prefix='fluxcell_'))
    try:
        to_fc(np.nan_to_num(bed, nan=0.0)).astype('<f4').tofile(work / 'bed.f32')
        (work / 'config.json').write_text(json.dumps(cfg))
        emit(type='progress', message=f'FluxCell: {w} x {h} cells at {dx:.0f} m, {duration:.1f} h simulated')
        node = os.environ.get('NODE_BINARY') or shutil.which('node') or 'node'
        backend = param('BACKEND', 'auto')
        p = None
        if backend in ('auto', 'gpu'):
            # WebGPU kernels (fused MUSCL-Hancock) in a headless browser; exit code 3 = no GPU adapter
            p = subprocess.run([node, str(HERE / 'solve_gpu.mjs'), str(work)], capture_output=True, text=True)
            if p.returncode == 3 and backend == 'auto':
                emit(type='progress', message=f'no WebGPU adapter ({p.stderr.strip()[-200:]}); using the CPU reference solver')
                p = None
        if p is None:
            p = subprocess.run([node, str(HERE / 'solve.mjs'), str(work)], capture_output=True, text=True)
        if p.returncode != 0:
            fail(f'FluxCell solver failed: {(p.stderr or p.stdout).strip()[-1500:]}')
        run = json.loads((work / 'run.json').read_text())
        n = w * h
        frames = np.fromfile(work / 'frames.f32', dtype='<f4').reshape(-1, h, w)[:, ::-1, :]
        maxd = np.fromfile(work / 'max_depth.f32', dtype='<f4').reshape(h, w)[::-1, :]
        arr = np.fromfile(work / 'arrival_s.f32', dtype='<f4').reshape(h, w)[::-1, :] / 3600
    finally:
        shutil.rmtree(work, ignore_errors=True)

    import pandas as pd
    import rasterio
    prof = {'driver': 'GTiff', 'width': w, 'height': h, 'count': 1, 'dtype': 'float32', 'crs': crs,
            'transform': transform, 'nodata': np.nan, 'compress': 'deflate'}
    files = {}
    for name, a in (('max_depth_m.tif', np.where(mask, np.nan, maxd)), ('arrival_time_h.tif', np.where(mask, np.nan, arr))):
        with rasterio.open(outdir / name, 'w', **prof) as dst:
            dst.write(a.astype('float32'), 1)
        files[name] = str(outdir / name)
    ts = pd.DataFrame(run['frames'])
    ts.insert(1, 'time_h', ts['time_s'] / 3600)
    ts.to_csv(outdir / 'flood_timeseries.csv', index=False)
    files['flood_timeseries.csv'] = str(outdir / 'flood_timeseries.csv')
    # Depth frames as one GeoTIFF band per saved time, for re-rendering (hydro-animate-raster).
    t_start = (record.get('inflow_window') or [None])[0]
    if t_start is not None:
        t_start = pd.Timestamp(t_start)
        t_start = t_start.tz_convert('UTC') if t_start.tzinfo else t_start
    names = [(t_start + pd.Timedelta(hours=float(t))).round('min').strftime('%Y-%m-%d %H:%M UTC') if t_start is not None else f't = {t:.2f} h'
             for t in ts['time_h']] if len(ts) == len(frames) else [f'Frame {i + 1}' for i in range(len(frames))]
    with rasterio.open(outdir / 'depth_frames_m.tif', 'w', **dict(prof, count=len(frames), predictor=3)) as dst:
        dst.write(np.where(mask[None], np.nan, frames).astype('float32'))
        dst.descriptions = tuple(names)
    files['depth_frames_m.tif'] = str(outdir / 'depth_frames_m.tif')
    files.update(figures(bed, frames, maxd, ts, thr, dx, outdir))

    supplied = ts['source_volume_m3'].iloc[-1]
    complete({**record, 'scheme': run['scheme'], 'steps': run['steps'], 'wall_seconds': round(run['wall_seconds'], 1),
              'simulated_hours': duration, 'frames': len(frames),
              'depth_frames': files['depth_frames_m.tif'], 'file': files['flood_timeseries.csv'],
              'peak_flooded_area_km2': round(float(ts['flooded_area_km2'].max()), 4),
              'max_depth_m': round(float(np.nanmax(maxd)), 3),
              'inflow_volume_m3': round(float(supplied), 1),
              'boundary_outflow_m3': round(float(ts['boundary_outflow_m3'].iloc[-1]), 1),
              'relative_mass_error': float(run['mass_error_m3'] / supplied) if supplied else None,
              'assumptions': [f'uniform Manning n = {manning}', f'{boundary} boundaries on all edges',
                              f'DEM averaged {factor} x {factor}' if factor > 1 else 'DEM at native resolution',
                              'bare-earth DEM: no buildings, culverts or channel bathymetry below the water surface'],
              'files': files, 'output_file': files['max_depth_m.tif']})


def figures(bed, frames, maxd, ts, thr, dx, outdir):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.animation import FuncAnimation, PillowWriter
    from matplotlib.colors import LightSource

    shade = LightSource(azdeg=315, altdeg=45).hillshade(np.nan_to_num(bed, nan=np.nanmin(bed)), vert_exag=2, dx=dx, dy=dx)
    vmax = max(float(np.nanpercentile(maxd[maxd > thr], 99)) if (maxd > thr).any() else 1.0, thr * 2)
    files = {}

    fig, ax = plt.subplots(figsize=(6.5, 5.5))
    ax.imshow(shade, cmap='gray')
    im = ax.imshow(np.ma.masked_less_equal(maxd, thr), cmap='Blues', vmin=0, vmax=vmax)
    fig.colorbar(im, ax=ax, label='Maximum depth (m)', shrink=0.8)
    ax.set_axis_off()
    fig.savefig(outdir / 'max_depth.png', dpi=200, bbox_inches='tight')
    plt.close(fig)
    files['max_depth.png'] = str(outdir / 'max_depth.png')

    step = max(1, len(frames) // 120)
    fig, ax = plt.subplots(figsize=(6.5, 5.5))
    ax.imshow(shade, cmap='gray')
    layer = ax.imshow(np.ma.masked_less_equal(frames[0], thr), cmap='Blues', vmin=0, vmax=vmax)
    fig.colorbar(layer, ax=ax, label='Depth (m)', shrink=0.8)
    title = ax.set_title('')
    ax.set_axis_off()

    def draw(i):
        layer.set_data(np.ma.masked_less_equal(frames[i], thr))
        title.set_text(f't = {ts["time_h"].iloc[i]:.2f} h')
        return layer, title

    FuncAnimation(fig, draw, frames=range(0, len(frames), step)).save(outdir / 'flood_animation.gif', writer=PillowWriter(fps=8))
    plt.close(fig)
    files['flood_animation.gif'] = str(outdir / 'flood_animation.gif')
    return files


if __name__ == '__main__':
    try:
        main()
    except hydroclaw._Done:
        pass
