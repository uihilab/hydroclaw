# Fractions skill score (Roberts and Lean 2008) of forecast grids against observed grids at the same
# valid times, by threshold and neighbourhood scale (pysteps.verification.spatialscores.fss). Cells
# missing in either field are left out (set to below threshold in both). Inputs: file (forecast NetCDF;
# an ensemble 'member' dimension is averaged to the ensemble mean), obs (observed NetCDF).
# Params: thresholds, scales (cells).
import numpy as np
import pandas as pd
import xarray as xr
from pysteps.verification.spatialscores import fss
p = inputs()
for k in ('file', 'obs'):
    if not p.get(k): fail(f"input '{k}' is missing")
f = xr.open_dataset(p['file']); o = xr.open_dataset(p['obs'])
var = next((v for v in f.data_vars if v in o.data_vars), None)
if var is None: fail(f'forecast and observed files share no variable ({list(f.data_vars)} vs {list(o.data_vars)})')
fv = f[var].mean('member') if 'member' in f[var].dims else f[var]
common = np.intersect1d(fv['time'].values, o['time'].values)
if not len(common): fail('forecast and observed grids share no valid time')
thr = p.get('thresholds') or [1, 5, 10]; sc = p.get('scales') or [1, 5, 11, 21]
thr = [float(x) for x in (thr if isinstance(thr, (list, tuple)) else [thr])]; sc = [int(x) for x in (sc if isinstance(sc, (list, tuple)) else [sc])]
issued = pd.Timestamp(f[var].attrs.get('issued', str(pd.Timestamp(fv['time'].values[0])))).tz_localize(None) if 'issued' in f[var].attrs else None
rows = []
for t in common:
    a = fv.sel(time=t).values.astype(float); b = o[var].sel(time=t).values.astype(float)
    if a.shape != b.shape: fail(f'grids differ in shape at {t}: {a.shape} vs {b.shape}')
    bad = ~(np.isfinite(a) & np.isfinite(b)); a = np.where(bad, 0.0, a); b = np.where(bad, 0.0, b)
    for th in thr:
        f0 = float((b >= th).mean())
        for s in sc:
            rows.append({'time': pd.Timestamp(t).strftime('%Y-%m-%dT%H:%M:%SZ'),
                         'lead_minutes': (pd.Timestamp(t) - issued) / pd.Timedelta(minutes=1) if issued is not None else None,
                         'threshold': th, 'scale_cells': s, 'fss': float(fss(a, b, th, s)), 'observed_fraction': f0, 'fss_uniform': 0.5 + f0 / 2})
res = pd.DataFrame(rows)
path = out(f'fss_{var}.csv'); res.to_csv(path, index=False)
first = res[res['time'] == res['time'].min()]
complete({'output_file': str(path), 'variable': var, 'valid_times': int(len(common)), 'thresholds': thr, 'scales_cells': sc,
          'mean_fss_by_threshold': res.groupby('threshold')['fss'].mean().round(3).to_dict(),
          'first_lead_fss': {f'{r.threshold:g}_mm_h_{r.scale_cells}_cells': round(r.fss, 3) for r in first.itertuples()} if len(first) <= 30 else None,          'function': 'pysteps.verification.spatialscores.fss'})
