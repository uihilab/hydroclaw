# Gauge adjustment of radar rainfall grids with wradlib.adjust, one time step at a time.
#   mean_field_bias: AdjustMFB, one factor per step (mfb_args method 'linregr', wradlib's default: the bias
#                    from the slope of a regression of gauge on radar, no adjustment when it is not robust;
#                    'mean' or 'median' of gauge/radar ratios with param mfb_method).
#   multiplicative / additive / mixed: AdjustMultiply / AdjustAdd / AdjustMixed, errors at the gauges
#   interpolated to every cell by inverse distance (wradlib.ipol.Idw).
# Radar at a gauge is the median of the 9 nearest cells; pairs below min_value are left out; with fewer
# than min_gauges valid gauges the step stays unadjusted (wradlib's mingages rule). Distances are computed
# in EPSG:5070 (CONUS Albers, m). Gauge values finer than the grid step are summed into the grid's
# intervals (t - step, t]. Leave-one-out cross-validation: each gauge is left out in turn and compared
# with the field adjusted by the others (nearest cell).
# Inputs: path (CF NetCDF, precipitation on time x lat x lon, mm), gauges (long CSV: date, site,
# precipitation, lat, lon; UTC). Params: method, min_gauges, min_value. Gauge intervals with reports
# covering less than 90% of the grid step are left out.
import numpy as np
import pandas as pd
import xarray as xr
import wradlib as wrl
from pyproj import Transformer
p = inputs()
for k in ('path', 'gauges'):
    if not p.get(k): fail(f"input '{k}' is missing")
method = str(p.get('method') or __MODE__ or 'mean_field_bias')
CLS = {'mean_field_bias': wrl.adjust.AdjustMFB, 'multiplicative': wrl.adjust.AdjustMultiply, 'additive': wrl.adjust.AdjustAdd, 'mixed': wrl.adjust.AdjustMixed}
if method not in CLS: fail(f'method must be one of {sorted(CLS)}')
ming = int(p.get('min_gauges') or 5); minval = float(p.get('min_value') if p.get('min_value') is not None else 0.5)
ds = xr.open_dataset(p['path'])
if 'precipitation' not in ds: fail(f"{p['path']} has no precipitation variable")
da = ds['precipitation'].transpose('time', 'lat', 'lon')
times = pd.DatetimeIndex(da['time'].values).tz_localize('UTC')
if len(times) < 1: fail('the grid has no time steps')
step = pd.Timedelta(minutes=float(np.median(np.diff(times.values).astype('timedelta64[s]').astype(float)) / 60)) if len(times) > 1 else pd.Timedelta(hours=1)
g = pd.read_csv(p['gauges'])
for c in ('date', 'site', 'precipitation', 'lat', 'lon'):
    if c not in g: fail(f"the gauge table needs a '{c}' column (columns: {list(g.columns)})")
g['t'] = pd.to_datetime(g['date'], utc=True)
g = g[np.isfinite(g['lat']) & np.isfinite(g['lon'])]
# sum gauge values into the grid intervals (t - step, t]; an interval with any missing value is missing
g['bin'] = g['t'].dt.ceil(step)
# a gauge interval counts only when its reports cover at least 90% of the grid step at the gauge's own
# reporting step (a record that stops inside an interval does not give a partial total)
native = g.sort_values('t').groupby('site')['t'].apply(lambda x: x.diff().median()).fillna(step)
agg = g.groupby(['site', 'bin']).agg(precipitation=('precipitation', lambda v: v.sum() if v.notna().all() else np.nan),
                                     n=('precipitation', 'size'), lat=('lat', 'first'), lon=('lon', 'first')).reset_index()
need = agg['site'].map(lambda s: 0.9 * (step / min(native[s], step)))
agg.loc[agg['n'] < need - 1e-9, 'precipitation'] = np.nan
sites = agg.groupby('site')[['lat', 'lon']].first()
tr = Transformer.from_crs('EPSG:4326', 'EPSG:5070', always_xy=True)
LON, LAT = np.meshgrid(da['lon'].values, da['lat'].values)
rx, ry = tr.transform(LON.ravel(), LAT.ravel()); raw_coords = np.column_stack([rx, ry])
gx, gy = tr.transform(sites['lon'].to_numpy(), sites['lat'].to_numpy()); gcoords = pd.DataFrame({'x': gx, 'y': gy}, index=sites.index)
out_grid = da.values.astype('float32').copy()   # steps without enough gauges stay unadjusted
rows = []; steps = []
nearest = wrl.adjust.RawAtObs(gcoords[['x', 'y']].to_numpy(), raw_coords, nnear=1)
for i, t in enumerate(times):
    raw = da.values[i].ravel().astype(float)
    obs_t = agg[agg['bin'] == t].set_index('site')['precipitation'].reindex(sites.index)
    ok = obs_t.notna().to_numpy()
    raw_at = nearest(raw)
    for s, o, r in zip(sites.index, obs_t.to_numpy(), raw_at):
        rows.append({'date': t.strftime('%Y-%m-%dT%H:%M:%SZ'), 'site': s, 'gauge': o, 'radar_raw': r})
    if ok.sum() < ming:
        steps.append({'date': t.strftime('%Y-%m-%dT%H:%M:%SZ'), 'gauges': int(ok.sum()), 'adjusted': False}); continue
    kw = {'mingages': ming, 'minval': minval}
    if method == 'mean_field_bias':   # wradlib's defaults for linregr: minslope 0.1, minr 0.5, maxp 0.01
        kw['mfb_args'] = {'method': str(p.get('mfb_method') or 'linregr'), 'minslope': 0.1, 'minr': 0.5, 'maxp': 0.01}
    adj = CLS[method](gcoords[['x', 'y']].to_numpy()[ok], raw_coords, **kw)
    res = adj(obs_t.to_numpy()[ok], raw)
    if res is not None and np.size(res) == raw.size:
        out_grid[i] = np.asarray(res, dtype='float32').reshape(da.shape[1:])
    # leave-one-out: adjust with the other gauges and read the adjusted field at the left-out gauge's cell
    # (AdjustBase.xvalidate fails in wradlib 2.9.8: it passes positional arguments to keyword-only __call__)
    idx = np.flatnonzero(ok); xy = gcoords[['x', 'y']].to_numpy(); ov = obs_t.to_numpy()
    for k in idx:
        rest = idx[idx != k]
        if len(rest) < ming: continue
        loo = CLS[method](xy[rest], raw_coords, **kw)(ov[rest], raw)
        if loo is None or np.size(loo) != raw.size: continue
        est = float(wrl.adjust.RawAtObs(xy[[k]], raw_coords, nnear=1)(np.asarray(loo, dtype=float))[0])
        rows.append({'date': t.strftime('%Y-%m-%dT%H:%M:%SZ'), 'site': sites.index[k], 'gauge': float(ov[k]), 'radar_raw': float(raw_at[k]), 'radar_adjusted_loo': est})
    steps.append({'date': t.strftime('%Y-%m-%dT%H:%M:%SZ'), 'gauges': int(ok.sum()), 'adjusted': True})
out_ds = ds.copy(); out_ds['precipitation'] = (da.dims, out_grid)
out_ds['precipitation'].attrs.update(units='mm', role='corrected', adjustment=f'wradlib {CLS[method].__name__}', min_gauges=ming, min_value=minval)
path = out('precipitation_adjusted.nc'); out_ds.to_netcdf(path, encoding={'precipitation': {'zlib': True, 'complevel': 4}})
cv = pd.DataFrame(rows); cvpath = out('gauge_adjustment_cv.csv'); cv.to_csv(cvpath, index=False)
def scores(o, e, m):
    if not m.any(): return None
    o, e = o[m], e[m]
    return {'pairs': int(m.sum()), 'bias_mm': round(float(np.mean(e - o)), 3), 'rmse_mm': round(float(np.sqrt(np.mean((e - o) ** 2))), 3),
            'ratio_of_totals': round(float(e.sum() / o.sum()), 3) if o.sum() > 0 else None}
l = cv[cv['radar_adjusted_loo'].notna()] if 'radar_adjusted_loo' in cv else cv.iloc[0:0]
o, rr, aa = (l[c].to_numpy(float) for c in ('gauge', 'radar_raw', 'radar_adjusted_loo')) if len(l) else (np.array([]),) * 3
same = np.isfinite(o) & np.isfinite(rr) & np.isfinite(aa) & ((o >= minval) | (rr >= minval) | (aa >= minval))
complete({'output_file': str(path), 'outputs': {'cv': str(cvpath)}, 'method': method, 'function': f'wradlib.adjust.{CLS[method].__name__}',
          'steps': len(times), 'steps_adjusted': int(sum(s['adjusted'] for s in steps)), 'gauges': int(len(sites)), 'step_minutes': step / pd.Timedelta(minutes=1),
          'leave_one_out_pairs': 'same gauge-hours for both scores (gauge, raw or adjusted at least min_value)',
          'raw_vs_gauges': scores(o, rr, same), 'adjusted_leave_one_out_vs_gauges': scores(o, aa, same),
          'per_step': steps})
