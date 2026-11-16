# AORC v1.1 1-km hourly forcing from the AWS Zarr stores (one per year), read by chunk for a bbox,
# a basin polygon (GeoJSON, or the divides of a hydrofabric GeoPackage) or a point; a gridded subset,
# basin-mean series with aggregate: basin, or the series of the cell nearest a point. Long periods are
# read in chunk-aligned time blocks (block: month by default; day, week, year or a number of hours),
# each written out before the next is read, so memory holds one block however long the period.
import numpy as np
import pandas as pd
import xarray as xr
from hydroclaw import inputs, out, emit, complete, fail
from range_read import (meter, open_zarr, zarr_estimate, guard, axis_index, bbox_of, geometry_of, point_of, lst,
                        chunk_len, block_steps, time_blocks, TimeAppender)

p = inputs()
VARS = {'precipitation': 'APCP_surface', 'air_temperature': 'TMP_2maboveground', 'shortwave_radiation': 'DSWRF_surface',
        'longwave_radiation': 'DLWRF_surface', 'specific_humidity': 'SPFH_2maboveground', 'eastward_wind': 'UGRD_10maboveground',
        'northward_wind': 'VGRD_10maboveground', 'air_pressure': 'PRES_surface'}
UNITS = {'precipitation': 'mm', 'air_temperature': 'degC', 'shortwave_radiation': 'W m-2', 'longwave_radiation': 'W m-2',
         'specific_humidity': 'kg kg-1', 'eastward_wind': 'm s-1', 'northward_wind': 'm s-1', 'air_pressure': 'Pa'}
names = lst(p.get('variables') or p.get('variable')) or ['precipitation']
inv = {v: k for k, v in VARS.items()}
names = [inv.get(n, n) for n in names]
bad = [n for n in names if n not in VARS]
if bad:
    fail(f'Unknown AORC variables {bad}; use {sorted(VARS)} (or the AORC names {sorted(VARS.values())})')
if not (p.get('start') and p.get('end')):
    fail('start and end are required (ISO 8601, UTC)')
t0, t1 = pd.Timestamp(p['start']), pd.Timestamp(p['end'])
if t1 < t0:
    fail(f'end {t1} is before start {t0}')
pt = point_of(p)
geom = None if pt else geometry_of(p)
narrowed = bool(pt or geom is not None or p.get('bbox'))
if pt:
    w, s, e, n = pt[0], pt[1], pt[0], pt[1]
elif narrowed:
    w, s, e, n = bbox_of(p, pad=0.01)
else:
    w = s = e = n = None
agg = 'point' if pt else str(p.get('aggregate') or 'none').lower()
if agg not in ('none', 'basin', 'point'):
    fail(f"aggregate must be none or basin (a point gives the cell series), got '{agg}'")
base = str(p.get('store') or 's3://noaa-nws-aorc-v1-1-1km').rstrip('/')
per_block = block_steps(p, 1, 'month')

plans, est = [], 0
for year in range(t0.year, t1.year + 1):
    ds, fs, root = open_zarr(f'{base}/{year}.zarr')
    ts = ds.indexes['time'].slice_indexer(max(t0, pd.Timestamp(f'{year}-01-01')), min(t1, pd.Timestamp(f'{year}-12-31T23:59')))
    if ts.stop - ts.start <= 0:
        continue
    lat, lon = ds['latitude'].values, ds['longitude'].values
    if not narrowed:
        yi, xi = slice(None), slice(None)
    elif pt:
        yi, xi = np.array([int(np.abs(lat - pt[1]).argmin())]), np.array([int(np.abs(lon - pt[0]).argmin())])
    else:
        yi, xi = axis_index(lat, s, n), axis_index(lon, w, e)
    sel = {'time': ts, 'latitude': yi, 'longitude': xi}
    for nm in names:
        est += zarr_estimate(ds, VARS[nm], sel, fs, root, sample=4)
    plans.append((ds, sel))
    if not narrowed:
        break
if not plans:
    fail(f'No AORC time steps between {t0} and {t1} (AORC v1.1 covers 1979-02-01 on)')
guard(est, p, 'AORC 1 km forcing', 'give bbox [west, south, east, north], geometry (a basin GeoJSON or hydrofabric '
      'GeoPackage) or point [lon, lat]', narrowed)

mask, writer, path, rows, blocks, cells, cell = None, None, None, 0, 0, None, None
for ds, sel in plans:
    ct = chunk_len(ds, VARS[names[0]], 'time')
    for a, b in time_blocks(sel['time'].start, sel['time'].stop - 1, ct, per_block):
        sub = ds[[VARS[nm] for nm in names]].isel(time=slice(a, b), latitude=sel['latitude'], longitude=sel['longitude']).load()
        sub = sub.rename({VARS[nm]: nm for nm in names})
        if 'air_temperature' in sub:
            sub['air_temperature'] = sub['air_temperature'] - 273.15
        for nm in names:
            sub[nm].attrs = {'units': UNITS[nm], 'aorc_name': VARS[nm]}
        if cells is None:
            cells = int(sub.sizes['latitude'] * sub.sizes['longitude'])
            if geom is not None:
                from shapely import contains_xy
                lon2, lat2 = np.meshgrid(sub['longitude'].values, sub['latitude'].values)
                mask = contains_xy(geom, lon2, lat2)
                if not mask.any():
                    fail('No AORC cell centre falls inside the basin polygon; give a bbox instead')
        m = xr.DataArray(mask, dims=('latitude', 'longitude')) if mask is not None else None
        if agg in ('basin', 'point'):
            if agg == 'basin':
                series = (sub.where(m) if m is not None else sub).mean(('latitude', 'longitude'))
            else:
                series = sub.isel(latitude=0, longitude=0)
                cell = [float(series['longitude']), float(series['latitude'])]
            df = series[names].to_dataframe()[names].reset_index()
            df.insert(0, 'datetime', pd.to_datetime(df.pop('time')).dt.strftime('%Y-%m-%dT%H:%M:%SZ'))
            path = path or out('aorc_basin_mean.csv' if agg == 'basin' else 'aorc_point.csv')
            df.to_csv(path, index=False, mode='a' if blocks else 'w', header=not blocks)
        else:
            if m is not None:
                sub = sub.where(m)
            sub = sub.rename({'latitude': 'lat', 'longitude': 'lon'})
            sub.attrs = {'Conventions': 'CF-1.8', 'source': f'NOAA AORC v1.1 1 km, {base}'}
            path = path or out('aorc_subset.nc')
            writer = writer or TimeAppender(path)
            writer.add(sub)
        blocks += 1
        rows += int(sub.sizes['time'])
        tt = pd.DatetimeIndex(sub['time'].values)
        emit(type='progress', message=f'AORC block {blocks}: {tt[0]:%Y-%m-%d %H}h..{tt[-1]:%Y-%m-%d %H}h, {meter.total() / 1e6:.1f} MB read so far')
if writer:
    writer.close()
rec = {'variables': names, 'units': {nm: UNITS[nm] for nm in names}, 'time_steps': rows, 'blocks': blocks,
       'block_steps': per_block, 'cells': cells, 'bbox': [w, s, e, n], 'aggregate': agg, 'time_zone': 'UTC',
       'source': f'NOAA AORC v1.1 1 km, {base}'}
if mask is not None:
    rec['cells_in_basin'] = int(mask.sum())
if cell:
    rec['cell_lonlat'] = cell
if agg != 'none':
    d = pd.read_csv(path, usecols=names)
    rec.update({nm + '_mean': float(d[nm].mean()) for nm in names})
complete({'output_file': path, **rec, **meter.record(est)})
