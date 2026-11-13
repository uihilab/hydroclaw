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


def read_dem(path, max_cells, resolution_m=None):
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
    if resolution_m:
        # the requested cell size, as a whole multiple of the DEM's own (10 m from 3DEP 1/3 arc-second)
        factor = max(1, int(round(resolution_m / abs(ds.transform.a))))
        if (ds.width // factor) * (ds.height // factor) > MAX_GRID_CELLS:
            fail(f'{ds.width // factor} x {ds.height // factor} cells at {resolution_m} m is more than {MAX_GRID_CELLS:,}: '
                 'clip the DEM to the floodplain reach of interest or give a coarser resolution_m')
    else:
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
    # More inflow hydrographs: a JSON list of {"file", "lon", "lat", "flow_col"?, "flow_units"?}
    inflows = json.loads(param('INFLOWS') or '[]')
    if inflow:
        inflows = [{'file': inflow, 'lon': param('INFLOW_LON', None, float), 'lat': param('INFLOW_LAT', None, float),
                    'flow_col': param('FLOW_COL'), 'flow_units': param('FLOW_UNITS')}] + inflows
    rain_file = param('RAIN_FILE')
    if not inflows and not rain and not rain_file:
        fail('give an inflow hydrograph (inflow or inflows) and/or rain (rain_mm_hr or rain_file); nothing is assumed')
    manning = param('MANNING', 0.035, float)
    max_cells = param('MAX_CELLS', 40000, int)
    resolution_m = param('RESOLUTION_M', 0.0, float) or None
    frame_min = param('FRAME_MINUTES', 15.0, float)
    thr = param('DEPTH_THRESHOLD_M', 0.05, float)
    boundary = param('BOUNDARY', 'outflow')
    scale = param('TIME_SCALE', 1.0, float)
    outdir = Path(param('OUTPUT_DIR', 'Analysis/outputs/flood_simulation'))
    outdir.mkdir(parents=True, exist_ok=True)

    z, transform, crs, factor = read_dem(dem_path, max_cells, resolution_m)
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
    if rain_file:
        cfg['rain_series'], rain_total = rain_series(rain_file, param('START'), param('END'))
        record.update(rain_file=rain_file, rain_total_mm=rain_total)
    cfg['sources'] = []
    entered = []
    for spec in inflows:
        lon, lat, inflow = spec.get('lon'), spec.get('lat'), spec.get('file')
        if lon is None or lat is None:
            fail(f'inflow {inflow}: give lon and lat (inflow_lon, inflow_lat) where it enters')
        series, col, units, t0, t1, note = hydrograph(inflow, spec.get('flow_col'), spec.get('flow_units'), param('START'), param('END'), scale)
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
        cfg['sources'].append({'cells': cells, 'series': series})
        duration = duration or series[-1][0] / 3600
        entered.append({'file': inflow, 'column': col, 'units': units, 'lon': lon, 'lat': lat,
                        'cell_elevation_m': round(float(bed[rr, cc]), 2), 'peak_m3s': max(q for _, q in series)})
        record.update(inflow=inflows[0]['file'], inflow_window=[t0, t1], time_scale=scale, inflows=entered,
                      peak_inflow_m3s=round(sum(e['peak_m3s'] for e in entered), 2))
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
            if w * h > CPU_MAX_CELLS:
                fail(f'no WebGPU adapter, and {w} x {h} cells is too many for the CPU reference solver '
                     f'(at most {CPU_MAX_CELLS:,}): run where a GPU is available or give a coarser resolution_m')
            p = subprocess.run([node, str(HERE / 'solve.mjs'), str(work)], capture_output=True, text=True)
        if p.returncode != 0:
            fail(f'FluxCell solver failed: {(p.stderr or p.stdout).strip()[-1500:]}')
        run = json.loads((work / 'run.json').read_text())
        n = w * h
        frames = np.fromfile(work / 'frames.f32', dtype='<f4').reshape(-1, h, w)[:, ::-1, :]
        maxd = np.fromfile(work / 'max_depth.f32', dtype='<f4').reshape(h, w)[::-1, :]
        arr = np.fromfile(work / 'arrival_s.f32', dtype='<f4').reshape(h, w)[::-1, :] / 3600
        vmax_c = np.fromfile(work / 'max_speed.f32', dtype='<f4').reshape(h, w)[::-1, :]
        dv_c = np.fromfile(work / 'max_dv.f32', dtype='<f4').reshape(h, w)[::-1, :]
    finally:
        shutil.rmtree(work, ignore_errors=True)

    import pandas as pd
    import rasterio
    prof = {'driver': 'GTiff', 'width': w, 'height': h, 'count': 1, 'dtype': 'float32', 'crs': crs,
            'transform': transform, 'nodata': np.nan, 'compress': 'deflate'}
    files = {}
    wet = (maxd > thr) & ~mask
    haz = hazard_class(maxd, vmax_c, dv_c, wet)
    for name, a in (('max_depth_m.tif', np.where(mask, np.nan, maxd)), ('arrival_time_h.tif', np.where(mask, np.nan, arr)),
                    ('max_velocity_m_s.tif', np.where(wet, vmax_c, np.nan)), ('max_depth_velocity_m2_s.tif', np.where(wet, dv_c, np.nan))):
        with rasterio.open(outdir / name, 'w', **prof) as dst:
            dst.write(a.astype('float32'), 1)
        files[name] = str(outdir / name)
    with rasterio.open(outdir / 'flood_hazard_class.tif', 'w', **dict(prof, dtype='uint8', nodata=0)) as dst:
        dst.write(haz, 1)
    files['flood_hazard_class.tif'] = str(outdir / 'flood_hazard_class.tif')
    cell_km2 = abs(transform.a * transform.e) / 1e6
    hz = pd.DataFrame({'class': [f'H{k}' for k in range(1, 7)], 'description': HAZARD_TEXT,
                       'area_km2': [round(float((haz == k).sum() * cell_km2), 4) for k in range(1, 7)]})
    hz.to_csv(outdir / 'flood_hazard_areas.csv', index=False)
    files['flood_hazard_areas.csv'] = str(outdir / 'flood_hazard_areas.csv')
    files['flood_extent.geojson'] = extent_geojson(wet, transform, crs, outdir / 'flood_extent.geojson')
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
    files.update(hazard_map(bed, haz, dx, transform, crs, outdir))
    hwm_event = param('HWM_EVENT', '')
    validation = validate_hwm(hwm_event, bed, maxd, wet, transform, crs, outdir, files) if hwm_event else None

    supplied = ts['source_volume_m3'].iloc[-1]
    complete({**record, 'scheme': run['scheme'], 'steps': run['steps'], 'wall_seconds': round(run['wall_seconds'], 1),
              'simulated_hours': duration, 'frames': len(frames),
              'depth_frames': files['depth_frames_m.tif'], 'file': files['flood_timeseries.csv'],
              'peak_flooded_area_km2': round(float(ts['flooded_area_km2'].max()), 4),
              'max_depth_m': round(float(np.nanmax(maxd)), 3),
              'max_velocity_m_s': round(float(np.nanmax(np.where(wet, vmax_c, np.nan))), 3) if wet.any() else 0.0,
              'cell_size_m': round(dx, 2),
              'hazard_area_km2': {r['class']: r['area_km2'] for _, r in hz.iterrows()},
              'extent': files['flood_extent.geojson'], 'hazard': files['flood_hazard_class.tif'],
              **({'hwm_validation': validation} if validation else {}),
              'inflow_volume_m3': round(float(supplied), 1),
              'boundary_outflow_m3': round(float(ts['boundary_outflow_m3'].iloc[-1]), 1),
              'relative_mass_error': float(run['mass_error_m3'] / supplied) if supplied else None,
              'assumptions': [f'uniform Manning n = {manning}', f'{boundary} boundaries on all edges',
                              f'DEM averaged {factor} x {factor}' if factor > 1 else 'DEM at native resolution',
                              'bare-earth DEM: no buildings, culverts or channel bathymetry below the water surface',
                              'hazard classes from each cell\'s maximum depth, velocity and depth x velocity over the run, which need not occur at the same time (conservative)'],
              'files': files, 'output_file': files['max_depth_m.tif']})


# Grid limits: GPU runs take millions of cells; the CPU reference solver is for small grids.
MAX_GRID_CELLS = 16_000_000
CPU_MAX_CELLS = 250_000

# General flood hazard vulnerability curves of Australian Rainfall and Runoff (Smith et al. 2014;
# Ball et al. 2019, Book 6 Chapter 7): limits of depth (m), velocity (m/s) and depth x velocity (m2/s).
HAZARD_LIMITS = [(0.3, 2.0, 0.3), (0.5, 2.0, 0.6), (1.2, 2.0, 0.6), (2.0, 2.0, 1.0), (4.0, 4.0, 4.0)]
HAZARD_TEXT = ['H1 generally safe for people, vehicles and buildings',
               'H2 unsafe for small vehicles',
               'H3 unsafe for vehicles, children and the elderly',
               'H4 unsafe for people and all vehicles',
               'H5 unsafe for people and vehicles; buildings need engineering design',
               'H6 unsafe for people and vehicles; all buildings vulnerable to failure']
HAZARD_COLORS = ['#c7e9b4', '#7fcdbb', '#fed976', '#fd8d3c', '#e31a1c', '#800026']


def hazard_class(d, v, dv, wet):
    """ARR hazard class 1-6 per flooded cell (0 where dry): the first class whose limits all hold."""
    out = np.zeros(d.shape, dtype='uint8')
    left = wet.copy()
    for k, (dl, vl, dvl) in enumerate(HAZARD_LIMITS, start=1):
        hit = left & (d <= dl) & (v <= vl) & (dv <= dvl)
        out[hit] = k
        left &= ~hit
    out[left] = 6
    return out


def extent_geojson(wet, transform, crs, path):
    """The flooded area (maximum depth above the threshold) as polygons in longitude/latitude."""
    import json as _json
    from rasterio.features import shapes
    from rasterio.warp import transform_geom
    feats = [{'type': 'Feature', 'properties': {'flooded': True},
              'geometry': transform_geom(crs, 'EPSG:4326', g, precision=6)}
             for g, val in shapes(wet.astype('uint8'), mask=wet, transform=transform) if val == 1]
    Path(path).write_text(_json.dumps({'type': 'FeatureCollection', 'features': feats}))
    return str(path)


def hazard_map(bed, haz, dx, transform, crs, outdir):
    """Hazard classes over a hillshade, in the DEM's projection (on a basemap in the figure viewer)."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.colors import LightSource, ListedColormap, BoundaryNorm
    from matplotlib.patches import Patch
    shade = LightSource(azdeg=315, altdeg=45).hillshade(np.nan_to_num(bed, nan=np.nanmin(bed)), vert_exag=2, dx=dx, dy=dx)
    h, w = haz.shape
    x0, y1 = transform * (0, 0)
    x1, y0 = transform * (w, h)
    try:
        import cartopy.crs as ccrs
        epsg = crs.to_epsg()
        proj = ccrs.epsg(epsg) if epsg else None
    except Exception:
        proj = None
    fig = plt.figure(figsize=(7, 6))
    ax = fig.add_subplot(projection=proj) if proj is not None else fig.add_subplot()
    ext = [x0, x1, y0, y1]
    kw = {'transform': proj} if proj is not None else {}
    ax.imshow(shade, cmap='gray', extent=ext, origin='upper', **kw)
    cm = ListedColormap(HAZARD_COLORS)
    ax.imshow(np.ma.masked_equal(haz, 0), cmap=cm, norm=BoundaryNorm(np.arange(0.5, 7.5), cm.N), extent=ext, origin='upper', interpolation='nearest', **kw)
    present = sorted(set(np.unique(haz)) - {0})
    ax.legend(handles=[Patch(color=HAZARD_COLORS[k - 1], label=HAZARD_TEXT[k - 1]) for k in present],
              loc='upper left', bbox_to_anchor=(1.02, 1), fontsize=8, frameon=False, title='Flood hazard (ARR)')
    ax.set_title(f'Flood hazard classes at {dx:.0f} m')
    fig.savefig(outdir / 'flood_hazard.png', dpi=200, bbox_inches='tight')
    plt.close(fig)
    return {'flood_hazard.png': str(outdir / 'flood_hazard.png')}


STN_API = 'https://api.waterdata.usgs.gov/stnservices'


def validate_hwm(event, bed, maxd, wet, transform, crs, outdir, files):
    """Simulated maximum water surface against the surveyed high-water marks of a USGS STN event.

    Each mark's NAVD88 elevation is compared with the bed elevation plus the maximum depth of the
    cell that holds it (marks outside the grid, or of another vertical datum, are left out), and
    each mark is checked for lying inside the simulated flood extent (Bales and Wagner 2009).
    """
    import urllib.request
    import pandas as pd
    from pyproj import Transformer
    # STN refuses requests without a named client
    get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'HydroClaw flood validation', 'Accept': 'application/json'}), timeout=120)
    with get(f'{STN_API}/hwms/?event={int(event)}') as r:
        marks = json.loads(r.read().decode())
    with get(f'{STN_API}/verticaldatums/') as r:
        datums = {d['id']: d.get('abbreviation') or d.get('name') for d in json.loads(r.read().decode())}
    to_grid = Transformer.from_crs('EPSG:4326', crs, always_xy=True)
    inv = ~transform
    h, w = maxd.shape
    rows = []
    for m in marks:
        if m.get('elev_ft') is None or m.get('latitude_dd') is None:
            continue
        x, y = to_grid.transform(m['longitude_dd'], m['latitude_dd'])
        c, r_ = inv * (x, y)
        c, r_ = int(c), int(r_)
        if not (0 <= r_ < h and 0 <= c < w) or not np.isfinite(bed[r_, c]):
            continue
        datum = datums.get(m.get('vdatum'), str(m.get('vdatum')))
        if 'NAVD' not in str(datum).upper():
            continue
        obs = float(m['elev_ft']) * 0.3048
        sim = float(bed[r_, c] + maxd[r_, c]) if wet[r_, c] else np.nan
        rows.append({'hwm_id': m['id'], 'longitude': m['longitude_dd'], 'latitude': m['latitude_dd'],
                     'quality': m.get('hwm_quality'), 'observed_wse_m': round(obs, 3), 'ground_m': round(float(bed[r_, c]), 3),
                     'simulated_wse_m': round(sim, 3) if np.isfinite(sim) else None, 'inside_extent': bool(wet[r_, c]),
                     'residual_m': round(sim - obs, 3) if np.isfinite(sim) else None})
    if not rows:
        return {'event': int(event), 'marks_in_domain': 0, 'note': 'no NAVD88 high-water marks of this event fall inside the model grid'}
    t = pd.DataFrame(rows)
    t.to_csv(outdir / 'hwm_comparison.csv', index=False)
    files['hwm_comparison.csv'] = str(outdir / 'hwm_comparison.csv')
    res = t['residual_m'].dropna()
    out = {'event': int(event), 'marks_in_domain': len(t), 'marks_inside_extent': int(t['inside_extent'].sum()),
           'hit_rate': round(float(t['inside_extent'].mean()), 3), 'compared': len(res),
           'bias_m': round(float(res.mean()), 3) if len(res) else None,
           'rmse_m': round(float(np.sqrt((res ** 2).mean())), 3) if len(res) else None,
           'mae_m': round(float(res.abs().mean()), 3) if len(res) else None,
           'within_0_3_m': round(float((res.abs() <= 0.3).mean()), 3) if len(res) else None,
           'file': files['hwm_comparison.csv']}
    if len(res):
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        d = t.dropna(subset=['residual_m'])
        fig, ax = plt.subplots(figsize=(5.5, 5.2))
        ax.scatter(d['observed_wse_m'], d['simulated_wse_m'], s=14, color='#1f4e79', label=f'High-water marks (n = {len(d)})')
        lo, hi = float(min(d['observed_wse_m'].min(), d['simulated_wse_m'].min())), float(max(d['observed_wse_m'].max(), d['simulated_wse_m'].max()))
        ax.plot([lo, hi], [lo, hi], color='k', lw=1, label='1:1')
        ax.set_xlabel('Observed high-water elevation (m NAVD88)')
        ax.set_ylabel('Simulated maximum water surface (m NAVD88)')
        ax.set_title(f"Bias {out['bias_m']:+.2f} m, RMSE {out['rmse_m']:.2f} m; {out['hit_rate']:.0%} of marks inside the extent", fontsize=9)
        ax.legend(frameon=False, fontsize=8)
        fig.savefig(outdir / 'hwm_validation.png', dpi=200, bbox_inches='tight')
        plt.close(fig)
        files['hwm_validation.png'] = str(outdir / 'hwm_validation.png')
    return out


def rain_series(path, start, end):
    """Rain as [[t (s from start), rate (m/s)], ...] from a CSV of depth per interval (date, mm).

    Each value is the depth fallen in the interval that ends at its time (MRMS and gauge
    convention); the rate holds over that interval.
    """
    import pandas as pd
    d = pd.read_csv(path)
    tc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    num = [c for c in d.columns if c != tc and pd.api.types.is_numeric_dtype(d[c])]
    vc = next((c for c in num if 'precip' in str(c).lower() or 'rain' in str(c).lower()), num[0] if num else None)
    if tc is None or vc is None:
        fail(f'rain_file {path}: needs a date column and a rain depth column (mm)')
    t = pd.to_datetime(d[tc], utc=True)
    if not start:
        fail('rain_file needs start (the simulation start time)')
    t0 = pd.Timestamp(start)
    t0 = t0.tz_convert('UTC') if t0.tzinfo else t0.tz_localize('UTC')
    s = pd.Series(pd.to_numeric(d[vc], errors='coerce').values, index=t).sort_index()
    if end:
        t1 = pd.Timestamp(end)
        t1 = t1.tz_convert('UTC') if t1.tzinfo else t1.tz_localize('UTC')
        s = s[(s.index > t0) & (s.index <= t1 + pd.Timedelta(hours=1))]
    else:
        s = s[s.index > t0]
    if s.isna().any():
        fail(f'rain_file {path}: {int(s.isna().sum())} missing values in the run window; nothing is assumed')
    out, prev = [], t0
    for ti, mm in s.items():
        dt = (ti - prev).total_seconds()
        if dt <= 0:
            continue
        rate = float(mm) / 1000 / dt
        a, b = (prev - t0).total_seconds(), (ti - t0).total_seconds()
        out += [[a, rate], [b, rate]]
        prev = ti
    if not out:
        fail(f'rain_file {path}: no values after start {start}')
    return out, round(float(s.sum()), 2)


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
