# ETCCDI precipitation indices (Zhang et al. 2011) from daily precipitation with xclim.indicators.atmos:
# Rx1day, Rx5day, R10mm and R20mm, SDII, PRCPTOT, CDD and CWD (dry_spell_max_length and wet_spell_max_length with a 1-day window, xclim 1.0's
# replacements for maximum_consecutive_dry_days and _wet_days). R95pTOT and R99pTOT sum the wet-day amounts
# above the 95th and 99th percentile of wet days in the base period (the ETCCDI amount, in mm; xarray). 'file' takes one file, a list or a
# step's outputs (NetCDF grids or a CSV series with a date column); files that are not precipitation are
# skipped. Per file: a NetCDF of the indices and a CSV of their area means per period.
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
import xclim
from xclim.indicators import atmos
xclim.set_options(check_missing='pct', missing_options={'pct': {'tolerance': 0.05}}).__enter__()

p = inputs()
files = files_of(p.get('file'))
if not files:
    fail("give 'file': daily precipitation (NetCDF or CSV)")
want = [str(i).lower() for i in (p.get('indices') or ['rx1day', 'rx5day', 'r95ptot', 'r99ptot', 'r10mm', 'r20mm', 'sdii', 'prcptot', 'cdd', 'cwd'])]
freq = {'annual': 'YS', 'monthly': 'MS', 'seasonal': 'QS-DEC'}.get(str(p.get('freq') or 'annual'), str(p.get('freq')))
wet = float(p.get('wet_day_threshold') or 1)
b0, b1 = str(p.get('base_start') or '1961')[:10], str(p.get('base_end') or '1990')[:10]
W = f'{wet} mm/d'
known = {'rx1day', 'rx5day', 'r95ptot', 'r99ptot', 'r10mm', 'r20mm', 'sdii', 'prcptot', 'cdd', 'cwd'}
if set(want) - known:
    fail(f"unknown indices {sorted(set(want) - known)}; known: {sorted(known)}")
outs, results, skipped = [], [], []
for f in files:
    if f.lower().endswith('.csv'):
        d = series_table(f)
        col = p.get('column') or next((c for c in d.columns if is_precip(c)), d.columns[0])
        pr = xr.DataArray(d[col].to_numpy(float), coords={'time': d.index}, dims='time', name='pr')
        ds = xr.Dataset()
    else:
        ds = xr.open_dataset(f, use_cftime=True)
        v = next((k for k in ds.data_vars if is_precip(k, ds[k])), None)
        if v is None:
            skipped.append(os.path.basename(f))
            continue
        pr = unit_step(ds[v])
        if 'source_id' in pr.dims:
            pr = pr.isel(source_id=0, drop=True)
    # A 365-day calendar on a complete daily axis (products such as gridMET skip days); a period with
    # more than 5% of its days missing gets no index value.
    pr = pr.convert_calendar('noleap', dim='time', use_cftime=True)
    t = pr.indexes['time']
    pr = pr.reindex(time=xr.date_range(f'{t[0].year}-{t[0].month:02d}-{t[0].day:02d}', f'{t[-1].year}-{t[-1].month:02d}-{t[-1].day:02d}', freq='D', calendar='noleap', use_cftime=True))
    pr = pr.load().assign_attrs(units='mm d-1', standard_name='precipitation_flux')   # daily amounts in mm
    idx = {}
    prcptot = atmos.wet_precip_accumulation(pr=pr, thresh=W, freq=freq)
    if isinstance(prcptot, xr.Dataset):
        prcptot = prcptot[next(iter(prcptot.data_vars))]
    for name in want:
        if name == 'rx1day':
            idx[name] = atmos.max_1day_precipitation_amount(pr=pr, freq=freq)
        elif name == 'rx5day':
            idx[name] = atmos.max_n_day_precipitation_amount(pr=pr, window=5, freq=freq)
        elif name in ('r10mm', 'r20mm'):
            idx[name] = atmos.wetdays(pr=pr, thresh=f'{name[1:3]} mm/d', freq=freq)
        elif name == 'sdii':
            idx[name] = atmos.daily_pr_intensity(pr=pr, thresh=W, freq=freq)
        elif name == 'prcptot':
            idx[name] = prcptot
        elif name == 'cdd':
            idx[name] = atmos.dry_spell_max_length(pr=pr, thresh=f'{wet} mm', window=1, freq=freq)
        elif name == 'cwd':
            idx[name] = atmos.wet_spell_max_length(pr=pr, thresh=f'{wet} mm', window=1, freq=freq)
        else:
            base = pr.sel(time=slice(b0, b1))
            if base.sizes['time'] < 365 * 10:
                fail(f'{os.path.basename(f)}: the base period {b0}..{b1} has {base.sizes["time"]} days; R95pTOT needs at least 10 years')
            q = base.where(base >= wet).quantile(int(name[1:3]) / 100, dim='time').drop_vars('quantile').assign_attrs(units='mm d-1')
            amt = pr.where((pr > q) & (pr >= wet), 0).resample(time=freq).sum().where(xr.DataArray(prcptot.notnull().transpose(*[d for d in pr.dims]).data, dims=pr.dims))
            idx[name] = amt.assign_attrs(units='mm', long_name=f'wet-day precipitation above the base-period {name[1:3]}th percentile')
    # an xclim indicator may return a Dataset with extra outputs (spell dates); keep the index
    idx = {k: (v[next(iter(v.data_vars))] if isinstance(v, xr.Dataset) and len(v.data_vars) else v) for k, v in idx.items()}
    bad = {k: type(v).__name__ for k, v in idx.items() if not isinstance(v, xr.DataArray)}
    if bad:
        fail(f'xclim returned no index array for {bad}')
    res = xr.Dataset({k: v.assign_attrs(units=str(v.attrs.get('units', ''))) for k, v in idx.items()})
    res.attrs = {'Conventions': 'CF-1.8', 'wet_day_threshold_mm': wet, 'freq': freq, 'base_period': f'{b0}..{b1}', 'xclim': xclim.__version__, **{k: ds.attrs[k] for k in ('experiment_id', 'source_id') if k in ds.attrs}}
    stem = os.path.splitext(os.path.basename(f))[0]
    path = out(f'etccdi_{stem}.nc')
    res.to_netcdf(path)
    sp = [d for d in res.dims if d != 'time']
    area = res.mean(sp) if sp else res
    tab = pd.DataFrame({f"{k}_{str(area[k].attrs.get('units', '')).replace(' ', '').replace('/', '_per_') or 'value'}": area[k].values.astype(float) for k in area.data_vars},
                       index=[str(t)[:10] for t in area.time.values])
    tpath = out(f'etccdi_{stem}.csv')
    tab.to_csv(tpath, index_label='date')
    yrs = np.array([int(str(t)[:4]) for t in area.time.values])
    inbase = (yrs >= int(b0[:4])) & (yrs <= int(b1[:4]))
    results.append({'file': path, 'table': tpath, 'source': stem, 'periods': int(area.sizes['time']),
                    'base_mean': {k: round(float(area[k].values[inbase].mean()), 2) for k in area.data_vars} if inbase.any() else None,
                    'last20_mean': {k: round(float(area[k].values[yrs > yrs.max() - 20].mean()), 2) for k in area.data_vars}})
    outs += [path, tpath]
if not results:
    fail(f'no precipitation among the files ({", ".join(skipped)})')
complete({'output_file': results[0]['file'], 'outputs': outs, 'results': results, 'rows': len(results), 'skipped_not_precipitation': skipped,
          'indices': want, 'freq': freq, 'wet_day_threshold_mm': wet, 'base_period': [b0, b1]})
