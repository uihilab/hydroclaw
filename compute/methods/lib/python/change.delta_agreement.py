# Ensemble change factors with sign agreement (Tebaldi et al. 2011; IPCC AR6 Atlas, Gutierrez et al. 2021).
# Per model and scenario: the change between the future and reference period means (percent for
# precipitation, difference otherwise or as 'kind' says). Ensemble 10th, 50th and 90th percentiles with
# xclim.ensembles.ensemble_percentiles; the fraction of models sharing the sign of the median change, and
# xclim.ensembles.robustness_fractions as the package's own count. A reference period past 2014 is taken
# from the scenario run of the same model. One NetCDF per variable (dims scenario, lat, lon).
import os
import numpy as np, pandas as pd, xarray as xr
import json as _json
PRECIP = ('pr', 'precip', 'precipitation', 'prcp', 'ppt', 'tp', 'rain')


def files_of(v):
    # a path, a list of paths, or a fetch step's outputs ([{file, ...}]); comma-separated text too
    if v is None or v == '' or v == []:
        return []
    if isinstance(v, str):
        v = _json.loads(v) if v.strip()[:1] == '[' else v.split(',')
    v = v if isinstance(v, list) else [v]
    return [str(x.get('file') or x.get('output_file')) if isinstance(x, dict) else str(x).strip() for x in v if x]


def is_precip(name, da=None):
    n = str(name).lower()
    sn = str((da.attrs if da is not None else {}).get('standard_name', '')).lower()
    return n in PRECIP or n.split('_')[0] in PRECIP or 'precipitation' in sn


def grid_var(ds, want=None):
    # the data variable of a CF NetCDF: the named one, else the only one on time or lat/lon
    if want and want in ds.data_vars:
        return want
    vs = [k for k, d in ds.data_vars.items() if 'time' in d.dims or {'lat', 'lon'} <= set(d.dims) or {'y', 'x'} <= set(d.dims)]
    if len(vs) != 1:
        fail(f"cannot tell which variable to use among {list(ds.data_vars)}; give 'variable'")
    return vs[0]


def series_table(path):
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f'{path} has no date column')
    d[dc] = pd.to_datetime(d[dc], errors='coerce')
    d = d.dropna(subset=[dc]).set_index(dc).sort_index()
    d.index.name = 'time'
    return d[[c for c in d.columns if pd.api.types.is_numeric_dtype(d[c])]]


def unit_step(da):
    # temperature to degC, precipitation fluxes to mm d-1, metres to mm (CF units)
    u = str(da.attrs.get('units', '')).replace(' ', '').lower()
    if u == 'k':
        return (da - 273.15).assign_attrs(da.attrs, units='degC')
    if u in ('kgm-2s-1', 'kg/m2/s', 'kgm**-2s**-1', 'mm/s', 'mms-1'):
        return (da * 86400).assign_attrs(da.attrs, units='mm d-1')
    if u == 'mm/day':
        return da.assign_attrs(units='mm d-1')
    if u == 'm':
        return (da * 1000).assign_attrs(da.attrs, units='mm')
    return da
from xclim import ensembles

p = inputs()
files = list(dict.fromkeys(files_of(p.get('file')) + files_of(p.get('hist'))))
if not files:
    fail("give 'file': the (bias-adjusted) projection files, historical and scenario runs")
ref_p = str(p.get('ref_period') or '1995-2014').split('-')
fut_p = str(p.get('future_period') or '2041-2060').split('-')
thr = float(p.get('agreement_threshold') or 0.8)
runs = {}
for f in files:
    ds = xr.open_dataset(f, use_cftime=True)
    v = grid_var(ds, p.get('variable'))
    da = ds[v]
    model = str(np.atleast_1d(ds['source_id'].values)[0]) if 'source_id' in ds.coords else os.path.basename(f)
    if 'source_id' in da.dims:
        da = da.isel(source_id=0, drop=True)
    runs[(v, model, ds.attrs.get('experiment_id', 'historical'))] = unit_step(da)
outs, table, summary = [], [], {}
for var in sorted({k[0] for k in runs}):
    pr = is_precip(var)
    kind = 'relative' if pr else str(p.get('kind') or 'difference')
    scens = sorted({k[2] for k in runs if k[0] == var and k[2] != 'historical'})
    if not scens:
        fail(f'{var}: no scenario runs (experiment_id other than historical) among the files')
    per_scen = []
    for sc in scens:
        refs, futs, models = [], [], []
        for (v, m, e), da in runs.items():
            if v != var or e != sc:
                continue
            both = xr.concat([x for x in (runs.get((var, m, 'historical')), da) if x is not None], 'time').sortby('time')
            both = both.isel(time=~both.get_index('time').duplicated())
            r = both.sel(time=slice(ref_p[0], ref_p[1]))
            fu = both.sel(time=slice(fut_p[0], fut_p[1]))
            if r.sizes['time'] == 0 or fu.sizes['time'] == 0:
                continue
            # annual means first, so robustness_fractions sees comparable yearly series
            refs.append(r.groupby('time.year').mean('time').rename(year='time'))
            futs.append(fu.groupby('time.year').mean('time').rename(year='time'))
            models.append(m)
        if len(models) < 2:
            fail(f'{var} {sc}: fewer than two models cover both {"-".join(ref_p)} and {"-".join(fut_p)}')
        grid = refs[0]
        align = lambda a: a.sel(lat=grid.lat, lon=grid.lon, method='nearest').assign_coords(lat=grid.lat, lon=grid.lon) if 'lat' in a.dims else a
        ref_e = xr.concat([align(a).assign_coords(time=np.arange(a.sizes['time'])) for a in refs], 'realization').assign_coords(realization=models)
        fut_e = xr.concat([align(a).assign_coords(time=np.arange(a.sizes['time'])) for a in futs], 'realization').assign_coords(realization=models)
        rm, fm = ref_e.mean('time'), fut_e.mean('time')
        delta = 100 * (fm - rm) / rm.where(rm != 0) if kind == 'relative' else fm - rm
        pct = ensembles.ensemble_percentiles(delta, values=[10, 50, 90], split=True)
        med = pct[f'{delta.name or "delta"}_p50'] if f'{delta.name or "delta"}_p50' in pct else pct[list(pct.data_vars)[1]]
        agree = (np.sign(delta) == np.sign(med)).mean('realization')
        try:
            rf = ensembles.robustness_fractions(fut_e.assign_attrs(units=ref_e.attrs.get('units', '1')), ref_e.assign_attrs(units=ref_e.attrs.get('units', '1')), test=None)
            xagree = rf['agree']
        except Exception as e:
            xagree = xr.full_like(agree, np.nan)
            summary.setdefault('notes', []).append(f'robustness_fractions: {type(e).__name__}: {e}')
        names = list(pct.data_vars)
        res = xr.Dataset({'delta_p10': pct[names[0]], 'delta_median': med, 'delta_p90': pct[names[-1]], 'agreement': agree,
                          'agreement_xclim': xagree, 'robust': (agree >= thr).astype('int8')}).expand_dims(scenario=[sc])
        res['delta_median'].attrs = {'units': '%' if kind == 'relative' else runs[(var, models[0], sc)].attrs.get('units', ''), 'long_name': f'ensemble median change of {var}'}
        per_scen.append(res)
        for i, m in enumerate(models):
            table.append({'variable': var, 'scenario': sc, 'model': m, 'kind': kind, 'ref_mean': float(rm.isel(realization=i).mean()),
                          'future_mean': float(fm.isel(realization=i).mean()), 'change_region_mean': float(delta.isel(realization=i).mean())})
        summary[f'{var}_{sc}'] = {'models': len(models), 'median_change_region_mean': round(float(med.mean()), 3), 'units': res['delta_median'].attrs['units'],
                                  'p10': round(float(pct[names[0]].mean()), 3), 'p90': round(float(pct[names[-1]].mean()), 3),
                                  'agreement_region_mean': round(float(agree.mean()), 3), 'robust_cell_fraction': round(float((agree >= thr).mean()), 3)}
    ds = xr.concat(per_scen, 'scenario')
    ds.attrs = {'Conventions': 'CF-1.8', 'variable': var, 'kind': kind, 'ref_period': '-'.join(ref_p), 'future_period': '-'.join(fut_p),
                'agreement_threshold': thr, 'method': 'change.delta_agreement (xclim.ensembles)'}
    path = out(f'change_{var}.nc')
    ds.to_netcdf(path)
    outs.append(path)
tpath = out('change_by_model.csv')
pd.DataFrame(table).to_csv(tpath, index=False)
complete({'output_file': outs[0], 'agreement': outs[0], 'outputs': outs + [tpath], 'table': tpath, 'summary': summary,
          'ref_period': '-'.join(ref_p), 'future_period': '-'.join(fut_p), 'agreement_threshold': thr})
