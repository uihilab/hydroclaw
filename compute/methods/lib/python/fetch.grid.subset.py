# Generic range subset of a remote gridded file: Zarr (s3/gs/http), NetCDF4/HDF5 (byte ranges or a
# kerchunk reference), GRIB2 (messages chosen from the .idx sidecar) or COG/GeoTIFF (windowed).
import numpy as np
import pandas as pd
from hydroclaw import inputs, out, emit, complete, fail
from range_read import (meter, open_zarr, open_netcdf, zarr_estimate, encoding_estimate, guard, axis_index, lon_index,
                        grib_messages, grib_to_dataset, cog_window, bbox_of, lst, chunk_len, block_steps, time_blocks, TimeAppender)

p = inputs()
url = str(p.get('url') or '')
if not url:
    fail('url is required (s3://, gs:// or https:// Zarr store, NetCDF4/HDF5, GRIB2 or COG/GeoTIFF)')
fmt = str(p.get('format') or '').lower()
if not fmt:
    u = url.lower().rstrip('/')
    fmt = ('zarr' if u.endswith('.zarr') or '.zarr/' in u else 'grib2' if u.endswith(('.grib2', '.grb2', '.grib', '.grb')) or any(x in u for x in ('.grib2', 'pgrb2', '.grb2', 'grib2.')) else
           'cog' if u.endswith(('.tif', '.tiff')) else 'netcdf' if u.endswith(('.nc', '.nc4', '.h5', '.hdf5', '.he5')) else '')
if fmt not in ('zarr', 'netcdf', 'grib2', 'cog'):
    fail(f'Cannot tell the format of {url}; pass format: zarr | netcdf | grib2 | cog')
variables = lst(p.get('variables') or p.get('variable'))
bbox = bbox_of(p) if (p.get('bbox') or p.get('geometry')) else None
est = 0
extra = {}

if fmt in ('zarr', 'netcdf'):
    if fmt == 'zarr':
        ds, fs, root = open_zarr(url)
    else:
        ds, fs, root = open_netcdf(url, refs=p.get('refs')), None, None
    variables = variables or [v for v in ds.data_vars if ds[v].ndim >= 2]
    miss = [v for v in variables if v not in ds.data_vars]
    if miss:
        fail(f'{miss} not in {url}; variables: {sorted(ds.data_vars)}')
    names = {c.lower(): c for c in ds.coords}
    lat = next((names[k] for k in ('lat', 'latitude', 'y') if k in names), None)
    lon = next((names[k] for k in ('lon', 'longitude', 'x') if k in names), None)
    tim = next((names[k] for k in ('time', 'valid_time', 't') if k in names), None)
    sel = {}
    if bbox and lat and lon and ds[lat].ndim == 1:
        w, s, e, n = bbox
        sel[lat] = axis_index(ds[lat].values, s, n)
        sel[lon] = lon_index(ds[lon].values, w, e)
    if tim and ds[tim].ndim == 1:
        sel[tim] = ds.indexes[tim].slice_indexer(p.get('start'), p.get('end'))
    for v in variables:
        vs = {d: x for d, x in sel.items() if d in ds[v].dims}
        est += zarr_estimate(ds, v, vs, fs, root) if fmt == 'zarr' else encoding_estimate(ds[v], vs)
    spatial = bool(lat and lon and any(lat in ds[v].dims or lon in ds[v].dims for v in variables))
    guard(est, p, f'{fmt} subset', 'give bbox [west, south, east, north] or geometry', narrowed=bool(bbox) or not spatial)
    timed = tim in sel and all(tim in ds[v].dims for v in variables)
    if timed:
        path = out(p.get('output_name') or 'grid_subset.nc')
        writer, ts = TimeAppender(path, time=tim), sel[tim]
        step_h = float(np.median(np.diff(ds[tim].values[:50])) / np.timedelta64(1, 'h')) if ds[tim].dtype.kind == 'M' and ds.sizes[tim] > 1 else 24.0
        for a, b in time_blocks(ts.start, ts.stop - 1, chunk_len(ds, variables[0], tim), block_steps(p, step_h, 'month')):
            writer.add(ds[variables].isel({**sel, tim: slice(a, b)}).load())
            emit(type='progress', message=f'{fmt} subset: through {writer.last[:16]}, {meter.total() / 1e6:.1f} MB read so far')
        writer.close()
        extra['time_steps'] = writer.steps
        sub = None
    else:
        sub = ds[variables].isel({d: x for d, x in sel.items()}).load()
elif fmt == 'grib2':
    match = p.get('match') or ('|'.join(f'^{v}:' for v in variables) if variables else None)
    if not match:
        fail("GRIB2 needs variables (idx names such as TMP, APCP) or match (a regex over the idx field 'VAR:LEVEL:FORECAST:', e.g. '^TMP:2 m above ground')")
    data, fields, est = grib_messages(url, match, p, 'GRIB2 subset')
    sub = grib_to_dataset(data, bbox)
    extra['messages'] = fields
else:
    if not bbox:
        fail('A COG/GeoTIFF subset needs bbox (or geometry)')
    sub, est = cog_window(url, bbox, bands=lst(p.get('bands')) or None)
    extra['bytes_read_note'] = 'GDAL /vsicurl/ range reads; bytes_read counts the tiles under the window'

if sub is not None:
    sub.attrs.update({'source': url, 'subset': f'bbox={bbox} start={p.get("start")} end={p.get("end")}'})
    path = out(p.get('output_name') or 'grid_subset.nc')
    sub.to_netcdf(path)
rec = meter.record(est)
if fmt == 'cog':
    rec['bytes_read'] = max(rec['bytes_read'], est); rec['mb_read'] = round(rec['bytes_read'] / 1e6, 3)
complete({'output_file': path, 'format': fmt, 'variables': list(sub.data_vars) if sub is not None else variables,
          'shape': {k: int(v) for k, v in sub.sizes.items()} if sub is not None else None,
          **extra, **rec})
