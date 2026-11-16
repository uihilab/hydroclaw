# NWM v3.0 retrospective CHRTOUT streamflow (hourly, 1979-02-01 to 2023-01-31) from the
# AWS Zarr store, read by chunk: only the time x feature_id chunks of the request. The time axis is
# computed from its CF units (hourly) and checked on the chunk read; the 2.7-million feature_id
# index is read once per machine and cached. Long periods are read in chunk-aligned time blocks
# (block: month by default; day, week, year or a number of hours), each appended to the output CSVs.
import json
import os
from pathlib import Path
import numpy as np
import pandas as pd
import zarr
from hydroclaw import inputs, out, emit, complete, fail
from range_read import meter, filesystem, guard, nldi_comid, lst, split_url, time_blocks, block_steps

p = inputs()
STORE = str(p.get('store') or 's3://noaa-nwm-retrospective-3-0-pds/CONUS/zarr/chrtout.zarr')
var = str(p.get('variable') or 'streamflow')
ids, mapping = [int(x) for x in lst(p.get('feature_id'))], {}
for site in lst(p.get('site') or p.get('usgs_site')):
    c = nldi_comid(site)
    ids.append(c)
    mapping[c] = f"USGS-{str(site).replace('USGS-', '')}"
if not ids:
    fail('Give feature_id (NWM reach ids) or site (USGS site numbers, mapped to NWM feature_id through the NLDI comid)')
if not (p.get('start') and p.get('end')):
    fail('start and end are required (ISO 8601, UTC)')
t0, t1 = pd.Timestamp(p['start']), pd.Timestamp(p['end'])

proto, root = split_url(STORE)
fs = filesystem(proto)
meta = json.loads(fs.cat(f'{root}/.zmetadata'))['metadata']
grp = zarr.open_group(fs.get_mapper(root), mode='r', zarr_format=2, use_consolidated=True)
if var not in grp:
    fail(f'{var} is not in {STORE}')
attrs = meta[f'{var}/.zattrs']
scale = float(attrs.get('scale_factor', 1.0)); offset = float(attrs.get('add_offset', 0.0))
fill = attrs.get('_FillValue', meta[f'{var}/.zarray'].get('fill_value'))
tunit = meta['time/.zattrs']['units']                      # 'hours since 1979-02-01T01:00:00'
base = pd.Timestamp(tunit.split('since', 1)[1].strip())
nt = grp['time'].shape[0]
i0 = max(0, int(np.ceil((t0 - base) / pd.Timedelta(hours=1))))
i1 = min(nt - 1, int(np.floor((t1 - base) / pd.Timedelta(hours=1))))
if i1 < i0:
    fail(f'No time steps between {t0} and {t1}; the NWM v3.0 retrospective covers {base:%Y-%m-%d} to {base + pd.Timedelta(hours=nt - 1):%Y-%m-%d}')
hours = grp['time'][i0:i1 + 1]
if not np.array_equal(np.asarray(hours, dtype='int64'), np.arange(i0, i1 + 1) + int(hours[0]) - i0):
    fail('The time axis is not hourly over the request; the store layout changed')
times = base + pd.to_timedelta(np.asarray(hours, dtype='int64'), unit='h')

cache = Path(os.environ.get('HYDROCLAW_CACHE') or Path.home() / '.cache' / 'hydroclaw') / 'nwm_v3_retro_feature_id.npy'
from_cache = cache.exists()
if from_cache:
    fid = np.load(cache)
else:
    fid = grp['feature_id'][:]
    cache.parent.mkdir(parents=True, exist_ok=True); np.save(cache, fid)
order = np.argsort(fid)
k = np.clip(np.searchsorted(fid, ids, sorter=order), 0, len(fid) - 1)
pos, missing = [], []
for i, j in zip(ids, k):
    (pos.append(int(order[j])) if fid[order[j]] == i else missing.append(i))
if not pos:
    fail(f'No requested feature_id is in the NWM v3.0 channel network: {missing}')

arr = grp[var]
ct, cf = arr.chunks
touched = sorted({(a, int(q) // cf) for a in range(i0 // ct, i1 // ct + 1) for q in pos})
sep = meta[f'{var}/.zarray'].get('dimension_separator') or '.'
est = sum(fs.size(f'{root}/{var}/{a}{sep}{b}') for a, b in touched)
guard(est, p, 'NWM v3.0 retrospective', 'give feature_id (NWM reach ids) or site (USGS site numbers)')
pos = list(dict.fromkeys(pos))
stats, blocks = {}, 0
for a, b in time_blocks(i0, i1, ct, block_steps(p, 1, 'month')):
    raw = arr.get_orthogonal_selection((slice(a, b), np.array(pos))).astype('float64')
    if fill is not None:
        raw[raw == fill] = np.nan
    vals = raw * scale + offset
    tt = times[a - i0:b - i0]
    for j, q in enumerate(pos):
        f = int(fid[q])
        st = stats.setdefault(f, {'path': out(f'nwm_retro_{f}.csv'), 'n': 0, 'sum': 0.0, 'count': 0, 'max': -np.inf})
        pd.DataFrame({'datetime': tt.strftime('%Y-%m-%dT%H:%M:%SZ'), 'discharge': np.round(vals[:, j], 3)}).to_csv(
            st['path'], index=False, mode='a' if st['n'] else 'w', header=not st['n'])
        ok = vals[:, j][~np.isnan(vals[:, j])]
        st['n'] += len(tt); st['sum'] += float(ok.sum()); st['count'] += len(ok)
        st['max'] = max(st['max'], float(ok.max())) if len(ok) else st['max']
    blocks += 1
    emit(type='progress', message=f'NWM block {blocks}: {tt[0]:%Y-%m-%d}..{tt[-1]:%Y-%m-%d}, {meter.total() / 1e6:.1f} MB read so far')
files = [{'file': st['path'], 'feature_id': f, 'site': mapping.get(f), 'rows': st['n'],
          'mean_m3s': st['sum'] / st['count'] if st['count'] else None, 'max_m3s': st['max'] if st['count'] else None}
         for f, st in stats.items()]
complete({'output_file': files[0]['file'], 'files': files, 'missing_feature_ids': missing, 'units': 'm3 s-1',
          'time_zone': 'UTC', 'chunks_read': len(touched), 'blocks': blocks, 'feature_id_index': 'local cache' if from_cache else 'store (cached for next runs)',
          'source': f'NOAA NWM v3.0 retrospective CHRTOUT {var}, {STORE}', **meter.record(est)})
