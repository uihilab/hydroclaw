# z-scores by calendar period: subtract the mean and divide by the standard deviation (ddof = 1)
# of the value's calendar month or day of year, or of the whole record (by = none); per station
# when the table has a station column. A grid (NetCDF) is standardized cell by cell with
# xarray groupby. Groups with fewer than 3 values are left missing.
import numpy as np
import pandas as pd

p = inputs()
src = p.get('file') or p.get('path') or fail("input 'file' is missing")
by = str(p.get('by', 'month')).lower()
if by not in ('none', 'month', 'dayofyear'):
    fail("by must be none, month or dayofyear")
if str(src).lower().endswith(('.nc', '.nc4', '.zarr')):
    import xarray as xr
    ds = xr.open_zarr(src) if str(src).endswith('.zarr') else xr.open_dataset(src)
    tn = next((c for c in ds.dims if c.lower() in ('time', 'day', 'date')), None) or fail('the grid has no time dimension')
    vars_ = [v for v in ds.data_vars if tn in ds[v].dims]
    res = xr.Dataset()
    for v in vars_:
        a = ds[v]
        if by == 'none':
            m, s, n = a.mean(tn), a.std(tn, ddof=1), a.count(tn)
            z = (a - m) / s
            z = z.where(n >= 3)
        else:
            g = a.groupby(f'{tn}.{by}')
            m, s, n = g.mean(tn), g.std(tn, ddof=1), g.count(tn)
            z = ((a.groupby(f'{tn}.{by}') - m).groupby(f'{tn}.{by}') / s.where(n >= 3))
        z = z.drop_vars([c for c in z.coords if c in ('month', 'dayofyear')], errors='ignore')
        z.attrs = {'long_name': f'{v} standardized by {by}', 'units': '1'}
        res[f'{v}_z'] = z
    path = out('standardized.nc')
    res.to_netcdf(path)
    complete({'output_file': str(path), 'by': by, 'variables': [f'{v}_z' for v in vars_], 'shape': dict(res.sizes)})
else:
    d = pd.read_csv(src)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None) or fail('the file has no date column')
    t = pd.to_datetime(d[dc], errors='coerce')
    st = next((c for c in d.columns if str(c).lower() in ('station', 'site', 'site_no', 'station_id')), None)
    skip = {'lat', 'lon', 'latitude', 'longitude', 'elevation', 'elevation_m', 'year', 'month', 'doy'}
    cols = p.get('file_column') or p.get('column')
    cols = [cols] if isinstance(cols, str) else (cols or [c for c in d.columns if c not in (dc, st) and str(c).lower() not in skip
                                                           and not str(c).endswith(('_flag', '_mflag', '_qflag', '_sflag', '_qc')) and pd.api.types.is_numeric_dtype(d[c])])
    if not cols:
        fail('no numeric value column to standardize')
    keys = ([d[st]] if st else []) + ([t.dt.month] if by == 'month' else [t.dt.dayofyear] if by == 'dayofyear' else [])
    res = pd.DataFrame({'date': t.dt.strftime('%Y-%m-%d')})
    if st:
        res[st] = d[st]
    small = 0
    for c in cols:
        v = pd.to_numeric(d[c], errors='coerce')
        g = v.groupby(keys) if keys else v.groupby(np.zeros(len(v)))
        m, s, n = g.transform('mean'), g.transform(lambda x: x.std(ddof=1)), g.transform('count')
        z = (v - m) / s
        small += int(((n < 3) & v.notna()).sum())
        res[f'{c}_z'] = z.where(n >= 3).round(6)
    path = out('standardized.csv')
    res.to_csv(path, index=False)
    complete({'output_file': str(path), 'by': by, 'per_station': bool(st), 'columns': [f'{c}_z' for c in cols], 'rows': len(res),
              'values_in_groups_under_3': small,
              'check': {f'{c}_z': {'mean': round(float(res[f'{c}_z'].mean()), 4), 'std': round(float(res[f'{c}_z'].std()), 4)} for c in cols}})
