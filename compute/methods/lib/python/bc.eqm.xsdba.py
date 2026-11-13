# Empirical quantile mapping (Gudmundsson 2012) with xsdba.EmpiricalQuantileMapping. Per group (calendar
# month by default) the quantiles of the historical simulation are mapped onto those of the observations
# over the training period, and the factors are applied to every simulated value. The simulation is put
# on the observation grid first (nearest cell), so the mapping also downscales. Precipitation is adjusted
# multiplicatively, other variables as 'kind' says. 'file' and 'hist' take one file, a list, or a fetch
# step's outputs; for CMIP6 the training years after 2014 come from the same model's scenario run.
# One adjusted NetCDF per simulated file.
import sys, os, importlib, importlib.util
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
# xsdba 0.7 imports xclim.indices, which xclim 1.0 renamed xclim.compute. EQM uses none of the
# functions involved, so the old module names point at the new ones before xsdba is imported.
try:
    import xclim, xclim.compute
    if importlib.util.find_spec('xclim.indices') is None:
        sys.modules['xclim.indices'] = xclim.compute
        for s in ('run_length', 'generic', 'stats'):
            m = sys.modules['xclim.indices.' + s] = importlib.import_module('xclim.compute.' + s)
            for n in ('compare', 'select_resample_op', 'fit', 'parametric_quantile'):
                if not hasattr(m, n):
                    def absent(*a, _n=n, **k):
                        raise NotImplementedError(f'{_n} is not in xclim {xclim.__version__}')
                    setattr(m, n, absent)
except ImportError:
    pass
import xsdba

p = inputs()
sims = files_of(p.get('file'))
hists = files_of(p.get('hist')) or sims
obs_files = files_of(p.get('obs'))
if not sims or not obs_files:
    fail("give 'file' (the simulation) and 'obs' (the observations)")
group = str(p.get('group') or 'time.month')
nq = int(p.get('nquantiles') or 50)
t0, t1 = str(p.get('train_start') or '1991-01-01')[:10], str(p.get('train_end') or '2020-12-31')[:10]


def load(path, want=None):
    if path.lower().endswith('.csv'):
        d = series_table(path)
        col = want if want in d.columns else d.columns[0]
        return xr.DataArray(d[col].to_numpy(float), coords={'time': d.index}, dims='time', name=col)
    ds = xr.open_dataset(path, use_cftime=True)
    v = grid_var(ds, want)
    da = ds[v]
    for d in ('source_id', 'member_id'):
        if d in da.dims:
            da = da.isel({d: 0}, drop=True)
    if 'experiment_id' in ds.attrs:
        da.attrs['experiment_id'] = ds.attrs['experiment_id']
    if 'source_id' in ds.coords:
        da.attrs['source_id'] = str(np.atleast_1d(ds['source_id'].values)[0])
    return unit_step(da.rename(v))


def obs_for(var):
    # the observed variable that matches the simulated one (gridMET gives Tmin and Tmax, not Tmean)
    for f in obs_files:
        if f.lower().endswith('.csv'):
            return load(f)
        names = list(xr.open_dataset(f).data_vars)
        if is_precip(var):
            hit = next((n for n in names if is_precip(n)), None)
            if hit:
                return load(f, hit)
        elif var in names:
            return load(f, var)
        elif var == 'tas':
            lo = next((n for n in names if n in ('tmmn', 'tmin', 'tasmin')), None)
            hi = next((n for n in names if n in ('tmmx', 'tmax', 'tasmax')), None)
            if lo and hi:
                return ((load(f, lo) + load(f, hi)) / 2).rename('tas').assign_attrs(units='degC')
    fail(f"no observed variable matches the simulated '{var}' in {obs_files}")


def noleap(da):
    return da.convert_calendar('noleap', dim='time', use_cftime=True)


def on_grid(da, ref):
    if 'lat' in ref.dims and 'lat' in da.dims:
        da = da.sel(lat=ref.lat, lon=ref.lon, method='nearest').assign_coords(lat=ref.lat, lon=ref.lon)
    return da


meta = {}
for f in dict.fromkeys(sims + hists):
    da = load(f)
    meta[f] = (da.attrs.get('source_id', os.path.basename(f)), da.name, da.attrs.get('experiment_id', ''))
outputs, notes, obs_cache = [], [], {}
for f in sims:
    model, var, exp = meta[f]
    if var not in obs_cache:
        obs_cache[var] = noleap(obs_for(var))
    ref = obs_cache[var].sel(time=slice(t0, t1)).load()
    same = [h for h in hists if meta[h][:2] == (model, var)]
    if any(meta[h][2] for h in same):
        scen = exp if exp != 'historical' else next((meta[h][2] for h in same if meta[h][2] not in ('historical', '')), None)
        pieces = [h for h in same if meta[h][2] in ('historical', scen)]
    else:
        pieces = same or [f]
    hist = xr.concat([noleap(load(h)) for h in pieces], 'time').sortby('time')
    hist = hist.isel(time=~hist.get_index('time').duplicated())
    hist = on_grid(hist.sel(time=slice(t0, t1)), ref).load()
    sim = on_grid(noleap(load(f)), ref).load()
    if hist.sizes['time'] < 0.8 * ref.sizes['time']:
        fail(f'{os.path.basename(f)}: the simulation covers {hist.sizes["time"]} of {ref.sizes["time"]} training steps {t0}..{t1}')
    pr = is_precip(var, sim)
    kind = '*' if pr or p.get('kind') == 'multiplicative' else '+'
    if pr and p.get('kind') == 'additive':
        notes.append('precipitation adjusted multiplicatively; kind additive applies to the other variables')
    out_units = ref.attrs.get('units') or sim.attrs.get('units') or ''
    work = 'mm d-1' if pr else ('degC' if out_units == 'degC' else '1')   # one unit for all three, as xsdba checks
    for a in (ref, hist, sim):
        a.attrs['units'] = work
    per_group = ref.sizes['time'] / {'time.month': 12, 'time.season': 4, 'time.dayofyear': 365}.get(group, 1)
    q = int(min(nq, max(5, per_group)))
    eqm = xsdba.EmpiricalQuantileMapping.train(ref, hist, nquantiles=q, group=group, kind=kind)
    adj = eqm.adjust(sim, extrapolation='constant', interp='nearest')
    if pr:
        adj = adj.clip(min=0)
    adj = adj.rename(var).assign_attrs(units=out_units, bias_adjustment=f'xsdba {xsdba.__version__} EmpiricalQuantileMapping kind={kind} group={group} nquantiles={q} trained {t0}..{t1}')
    ds = adj.to_dataset().expand_dims(source_id=[model])
    ds.attrs = {'Conventions': 'CF-1.8', 'experiment_id': exp, 'source_id': model}
    path = out(f"eqm_{os.path.splitext(os.path.basename(f))[0]}.nc")
    ds.to_netcdf(path)
    tr = adj.sel(time=slice(t0, t1))
    outputs.append({'file': path, 'source_id': model, 'experiment_id': exp, 'variable_id': var, 'kind': kind, 'nquantiles': q,
                    'train_mean_obs': round(float(ref.mean()), 4), 'train_mean_raw': round(float(hist.mean()), 4),
                    'train_mean_adjusted': round(float(tr.mean()), 4) if tr.sizes['time'] else None,
                    'start': str(adj.time.values[0])[:10], 'end': str(adj.time.values[-1])[:10]})
complete({'output_file': outputs[0]['file'], 'outputs': outputs, 'rows': len(outputs), 'train_period': [t0, t1], 'group': group,
          'notes': sorted(set(notes)), 'grid': 'observation grid (simulation taken at the nearest cell)', 'package': f'xsdba {xsdba.__version__}'})
