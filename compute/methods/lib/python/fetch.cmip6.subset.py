# CMIP6 daily or monthly variables from the Pangeo Zarr catalogue (gs://cmip6), cut to the bbox and read
# in chunk-aligned time blocks (block: year by default), each appended to the output NetCDF;
# and period by chunk: no whole-file downloads. The catalogue CSV is cached once per machine.
import os
from pathlib import Path
import numpy as np
import pandas as pd
from hydroclaw import inputs, out, emit, complete, fail
from range_read import (meter, open_zarr, zarr_estimate, guard, axis_index, lon_index, bbox_of, http_get, lst, GB,
                        chunk_len, block_steps, time_blocks, TimeAppender)

p = inputs()
CATALOG = 'https://cmip6.storage.googleapis.com/pangeo-cmip6.csv.gz'
variables = lst(p.get('variable_id'))
models = lst(p.get('source_id'))
if not variables:
    fail('variable_id is required (e.g. pr, tas, tasmax)')
if not models:
    fail('source_id is required: name the models (e.g. GFDL-ESM4, MPI-ESM1-2-HR); all models at once is rarely a small request')
experiments = lst(p.get('experiment_id')) or ['historical', 'ssp245']
members = lst(p.get('member_id')) or ['r1i1p1f1']
table = str(p.get('table_id') or 'day')
if not (p.get('start') and p.get('end')):
    fail('start and end are required (YYYY-MM-DD)')
start, end = str(pd.Timestamp(p['start']).date()), str(pd.Timestamp(p['end']).date())
w, s, e, n = bbox_of(p)

cache = Path(os.environ.get('HYDROCLAW_CACHE') or Path.home() / '.cache' / 'hydroclaw') / 'pangeo-cmip6.csv.gz'
catalog_bytes = 0
if not cache.exists():
    cache.parent.mkdir(parents=True, exist_ok=True)
    data = http_get(CATALOG, timeout=300); catalog_bytes = len(data)
    cache.write_bytes(data)
cat = pd.read_csv(cache)
q = cat[cat.source_id.isin(models) & cat.experiment_id.isin(experiments) & cat.member_id.isin(members)
        & (cat.table_id == table) & cat.variable_id.isin(variables)]
if q.empty:
    fail(f'No Pangeo CMIP6 store for {models} {experiments} {members} {table} {variables}')
# native grid (gn) before regridded (gr*), newest version first
q = q.assign(native=q.grid_label.ne('gn')).sort_values(['native', 'version'], ascending=[True, False])
q = q.drop_duplicates(['source_id', 'experiment_id', 'member_id', 'variable_id'])

plans, skipped, est = [], [], 0
for r in q.itertuples():
    ds, fs, root = open_zarr(r.zstore, cftime=True)
    v = r.variable_id
    lon_name = 'lon' if 'lon' in ds.coords else 'longitude'
    lat_name = 'lat' if 'lat' in ds.coords else 'latitude'
    if ds[lon_name].ndim != 1:
        skipped.append(f'{r.source_id} {r.experiment_id} {v}: curvilinear grid'); continue
    yi = axis_index(ds[lat_name].values, s, n)
    xi = lon_index(ds[lon_name].values, w, e)
    if isinstance(xi, np.ndarray) and not len(xi):
        xi = np.array([int(np.abs(((ds[lon_name].values - (w + e) / 2) + 180) % 360 - 180).argmin())])
    ti = ds.indexes['time'].slice_indexer(start, end)
    if ti.stop - ti.start <= 0:
        skipped.append(f'{r.source_id} {r.experiment_id} {v}: no time steps in {start}..{end}'); continue
    sel = {'time': ti, lat_name: yi, lon_name: xi}
    est += zarr_estimate(ds, v, sel, fs, root, sample=4)
    plans.append((r, ds, sel, lat_name, lon_name))
if not plans:
    fail('Nothing to read: ' + '; '.join(skipped))
guard(est, p, 'CMIP6 subset', 'give bbox [west, south, east, north] or geometry')
STEP_H = {'day': 24, '3hr': 3, '6hrPlev': 6, '6hrPlevPt': 6, '1hr': 1}.get(table, 730)
outputs = []
for r, ds, sel, lat_name, lon_name in plans:
    v = r.variable_id
    path = out(f'cmip6_{table}_{v}_{r.source_id}_{r.experiment_id}_{r.member_id}.nc')
    writer, units, shape = TimeAppender(path), None, None
    for a, b in time_blocks(sel['time'].start, sel['time'].stop - 1, chunk_len(ds, v, 'time'), block_steps(p, STEP_H, 'year')):
        sub = ds[[v]].isel({**sel, 'time': slice(a, b)}).load()
        sub = sub.rename({lat_name: 'lat', lon_name: 'lon'}) if lat_name != 'lat' else sub
        u = sub[v].attrs.get('units')
        if v.startswith('pr') and u == 'kg m-2 s-1':
            sub[v] = sub[v] * 86400; sub[v].attrs['units'] = 'mm d-1'
        elif v.startswith('tas') and u == 'K':
            sub[v] = sub[v] - 273.15; sub[v].attrs['units'] = 'degC'
        keep = [c for c in sub.coords if c not in ('time', 'lat', 'lon')]
        sub = sub.drop_vars(keep + [x for x in sub.data_vars if x != v])
        writer.add(sub)
        units, shape = sub[v].attrs.get('units'), {k: int(x) for k, x in sub.sizes.items() if k != 'time'}
        emit(type='progress', message=f'CMIP6 {r.source_id} {r.experiment_id} {v}: through {writer.last[:10]}, {meter.total() / 1e6:.1f} MB read so far')
    writer.close()
    outputs.append({'file': path, 'source_id': r.source_id, 'experiment_id': r.experiment_id, 'member_id': r.member_id,
                    'variable_id': v, 'units': units, 'time_steps': writer.steps,
                    'start': writer.first[:10], 'end': writer.last[:10], 'shape': {'time': writer.steps, **shape},
                    'calendar': writer.calendar, 'grid_label': r.grid_label, 'zstore': r.zstore})
complete({'output_file': outputs[0]['file'], 'files': outputs, 'skipped': skipped, 'table_id': table,
          'catalog_bytes': catalog_bytes, **meter.record(est)})
