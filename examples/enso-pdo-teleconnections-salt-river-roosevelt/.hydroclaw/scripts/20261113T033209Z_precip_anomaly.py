# Calendar-period climatology and anomalies from a fixed base period with xarray groupby.
# climatology: select the base period, group by calendar month (or day of year, or season), take the
#   statistic of each group.
# anomaly: subtract from each value the climatology of its calendar period: the 'climatology' input when
#   given, else the one computed here from the base period (the whole record when no base is given).
# 'file' is a CF NetCDF grid or a CSV series with a date column (every numeric column is used).
# Grids: NetCDF out, plus the area-mean series as CSV. Series: CSV out.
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

MODE = "anomaly"
p = inputs()
files = files_of(p.get('file'))
if len(files) != 1:
    fail("give one 'file' (NetCDF grid or CSV series)")
f = files[0]
by = str(p.get('by') or 'month')
if by not in ('month', 'dayofyear', 'season'):
    fail("'by' is month, dayofyear or season")
stat = str(p.get('stat') or 'mean')
if p.get('sliding_base'):
    fail("sliding_base is not supported by anomaly.fixed_base; use a fixed base_start/base_end (CPC's ONI has enso.oni)")
b0 = str(p['base_start'])[:10] if p.get('base_start') else None
b1 = str(p['base_end'])[:10] if p.get('base_end') else None
grid = not f.lower().endswith('.csv')
if grid:
    src = xr.open_dataset(f, use_cftime=True)
    keep = [k for k, d in src.data_vars.items() if 'time' in d.dims and np.issubdtype(d.dtype, np.number)]
    data = src[keep]
    for k in keep:
        data[k] = unit_step(data[k])
else:
    tab = series_table(f)
    data = xr.Dataset({c: ('time', tab[c].to_numpy(float)) for c in tab.columns}, coords={'time': tab.index})
if not data.data_vars:
    fail(f'{f} has no numeric variables on a time axis')
key = f'time.{by}'


def clim_of(ds):
    base = ds.sel(time=slice(b0, b1))
    if base.sizes['time'] == 0:
        fail(f'no values in the base period {b0}..{b1}')
    g = base.groupby(key)
    if not hasattr(g, stat):
        fail(f"'stat' {stat} is not an xarray groupby statistic (mean, median, sum, std, min, max)")
    c = getattr(g, stat)('time', keep_attrs=True)
    yrs = base.time.dt.year
    return c, int(yrs.min()), int(yrs.max())


def area_mean(ds):
    sp = [d for d in ds.dims if d not in ('time', by, 'month', 'dayofyear', 'season')]
    return ds.mean(sp) if sp else ds


def suffix(da):
    u = str(da.attrs.get('units', '')).replace(' ', '').replace('/', '_per_')
    return f'_{u}' if u else ''


if MODE == 'climatology':
    c, y0, y1 = clim_of(data)
    c.attrs = {'Conventions': 'CF-1.8', 'statistic': stat, 'by': by, 'base_period': f'{y0}-{y1}', 'source_file': os.path.basename(f)}
    stem = os.path.splitext(os.path.basename(f))[0]
    if grid:
        path = out(f'climatology_{by}_{stem}.nc')
        c.to_netcdf(path)
    else:
        path = out(f'climatology_{by}_{stem}.csv')
        c.to_dataframe().to_csv(path)
    am = area_mean(c)
    tpath = None
    if grid:
        tpath = out(f'climatology_{by}_{stem}_area_mean.csv')
        pd.DataFrame({f'{k}{suffix(am[k])}': am[k].values for k in am.data_vars}, index=am[by].values).to_csv(tpath, index_label=by)
    v0 = list(am.data_vars)[0]
    complete({'output_file': path, 'outputs': [x for x in (path, tpath) if x], 'by': by, 'statistic': stat, 'base_period': [y0, y1],
              'variables': list(c.data_vars), 'rows': int(c.sizes[by]),
              'area_mean': {str(k): round(float(x), 3) for k, x in zip(am[by].values, am[v0].values)}, 'units': am[v0].attrs.get('units')})
    raise SystemExit(0)

# anomaly
cf = files_of(p.get('climatology'))
if cf:
    if cf[0].lower().endswith('.csv'):
        ct = pd.read_csv(cf[0]).set_index(by)
        c = xr.Dataset({k: (by, ct[k].to_numpy(float)) for k in ct.columns if pd.api.types.is_numeric_dtype(ct[k])}, coords={by: ct.index.values})
    else:
        c = xr.open_dataset(cf[0])
        for k in c.data_vars:
            c[k] = unit_step(c[k])
    if by not in c.dims:
        fail(f"the climatology has no '{by}' dimension (dims {list(c.dims)})")
    # match variables by name, or the single variable of each
    if set(data.data_vars) - set(c.data_vars):
        if len(data.data_vars) == 1 and len(c.data_vars) == 1:
            c = c.rename({list(c.data_vars)[0]: list(data.data_vars)[0]})
        else:
            fail(f'variables {sorted(set(data.data_vars) - set(c.data_vars))} are not in the climatology ({list(c.data_vars)})')
    if 'lat' in data.dims and 'lat' in c.dims:
        c = c.sel(lat=data.lat, lon=data.lon, method='nearest').assign_coords(lat=data.lat, lon=data.lon)
    for k in data.data_vars:
        cu, du = c[k].attrs.get('units'), data[k].attrs.get('units')
        if cu and du and cu.replace(' ', '') != du.replace(' ', ''):
            fail(f"{k}: the data are in '{du}' and the climatology in '{cu}'")
    base_note = c.attrs.get('base_period', 'given climatology')
else:
    c, y0, y1 = clim_of(data)
    base_note = f'{y0}-{y1}'
anom = (data.groupby(key) - c[list(data.data_vars)]).drop_vars(by, errors='ignore')
for k in anom.data_vars:
    anom[k].attrs = {'units': data[k].attrs.get('units', ''), 'long_name': f'anomaly of {k} from the {by} climatology ({base_note})'}
stem = os.path.splitext(os.path.basename(f))[0]
am = area_mean(anom)
cols = {f'{k}_anomaly{suffix(anom[k])}': am[k].values for k in am.data_vars}
dates = [str(t)[:10] for t in am.time.values]
if grid:
    path = out(f'anomaly_{stem}.nc')
    anom.attrs = {'Conventions': 'CF-1.8', 'by': by, 'base_period': base_note, 'source_file': os.path.basename(f)}
    anom.to_netcdf(path)
    tpath = out(f'anomaly_{stem}_area_mean.csv')
    pd.DataFrame(cols, index=dates).to_csv(tpath, index_label='date')
    outs = [path, tpath]
else:
    path = out(f'anomaly_{stem}.csv')
    frame = pd.DataFrame({**{f'{k}{suffix(data[k])}': data[k].values for k in data.data_vars}, **cols}, index=dates)
    frame.to_csv(path, index_label='date')
    outs = [path]
s = pd.Series(list(cols.values())[0])
complete({'output_file': path, 'outputs': outs, 'series_file': outs[-1], 'by': by, 'base_period': base_note, 'rows': len(dates),
          'columns': list(cols), 'first_column_mean': round(float(s.mean()), 4), 'first_column_std': round(float(s.std()), 4)})
