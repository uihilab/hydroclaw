# Operational NWM channel_rt forecasts (short or medium range) from s3://noaa-nwm-pds, read by
# byte range: feature_id once per cycle, then only the streamflow chunk(s) holding the reaches.
import re
import numpy as np
import pandas as pd
from hydroclaw import inputs, out, emit, complete, fail
from range_read import meter, filesystem, open_h5, h5_estimate, guard, nldi_comid, lst

p = inputs()
BUCKET = 'noaa-nwm-pds'
rng = str(p.get('range') or 'short_range')
if rng not in ('short_range', 'medium_range'):
    fail("range must be 'short_range' (18 h, hourly cycles) or 'medium_range' (member 1, 4 cycles a day)")
ids, mapping = [int(x) for x in lst(p.get('feature_id'))], {}
for site in lst(p.get('site') or p.get('usgs_site')):
    c = nldi_comid(site)
    ids.append(c)
    mapping[c] = f"USGS-{str(site).replace('USGS-', '')}"
if not ids:
    fail('Give feature_id (NWM reach ids) or site (USGS site numbers)')
fs = filesystem('s3')
folder = 'short_range' if rng == 'short_range' else 'medium_range_mem1'
tag = 'short_range.channel_rt' if rng == 'short_range' else 'medium_range.channel_rt_1'


def cycle_files(day, hour):
    try:
        keys = fs.ls(f'{BUCKET}/nwm.{day}/{folder}/')
    except FileNotFoundError:
        return []
    pat = re.compile(rf'nwm\.t{hour:02d}z\.{re.escape(tag)}\.f(\d{{3}})\.conus\.nc$')
    return sorted((int(m.group(1)), k) for k in keys for m in [pat.search(k)] if m)


if p.get('cycle'):
    c = pd.Timestamp(p['cycle'])
    files = cycle_files(f'{c:%Y%m%d}', c.hour)
    if not files:
        fail(f'No {rng} channel_rt files for cycle {c:%Y-%m-%d %HZ} in s3://{BUCKET} (the bucket keeps recent days only)')
else:
    days = sorted(d.rsplit('nwm.', 1)[1] for d in fs.ls(BUCKET) if re.search(r'nwm\.\d{8}$', d))[-3:]
    files, c = [], None
    full = 18 if rng == 'short_range' else 240
    for day in reversed(days):
        for hour in range(23, -1, -1):
            f = cycle_files(day, hour)
            if f and f[-1][0] >= full:
                files, c = f, pd.Timestamp(f'{day}T{hour:02d}')
                break
        if files:
            break
    if not files:
        fail(f'No complete {rng} cycle in the last days of s3://{BUCKET}')
max_lead = p.get('max_lead_hours')
if max_lead:
    files = [f for f in files if f[0] <= int(max_lead)]

first = open_h5(f's3://{files[0][1]}')
fid = first['feature_id'][:]
order = np.argsort(fid)
k = np.searchsorted(fid, ids, sorter=order)
pos, missing = [], []
for i, j in zip(ids, k):
    (pos.append(int(order[j])) if j < len(fid) and fid[order[j]] == i else missing.append(i))
if not pos:
    fail(f'No requested feature_id is in the NWM channel network: {missing}')
srt = np.argsort(pos)
pos_sorted = np.array(pos)[srt]
q = first['streamflow']
est = h5_estimate(q, [pos_sorted]) * len(files) + first['feature_id'].id.get_storage_size()
guard(est, p, f'NWM {rng} forecast', 'give feature_id (NWM reach ids) or site (USGS site numbers)')
one = lambda a, d: float(np.asarray(a if a is not None else d).ravel()[0])
scale = one(q.attrs.get('scale_factor'), 1.0); offset = one(q.attrs.get('add_offset'), 0.0)
fill = q.attrs.get('_FillValue')
fill = None if fill is None else np.asarray(fill).ravel()[0]
rows = []
for lead, key in files:
    h = first if key == files[0][1] else open_h5(f's3://{key}')
    raw = h['streamflow'][pos_sorted].astype('float64')
    if fill is not None:
        raw[raw == fill] = np.nan
    vals = raw * scale + offset
    tm = h['time']
    unit = tm.attrs.get('units', b'minutes since 1970-01-01 00:00:00 UTC')
    unit = unit.decode() if isinstance(unit, bytes) else str(unit)
    base = pd.Timestamp(unit.split('since', 1)[1].strip().replace(' UTC', ''))
    step = unit.split()[0]
    valid = base + pd.to_timedelta(float(np.asarray(tm[:]).ravel()[0]), unit={'minutes': 'min', 'hours': 'h', 'seconds': 's'}.get(step, 'min'))
    for j, i in enumerate(srt):
        rows.append({'feature_id': int(fid[pos[i]]), 'valid_time': valid, 'lead_hours': lead, 'discharge': vals[j]})
df = pd.DataFrame(rows)
outs = []
for f, g in df.groupby('feature_id'):
    path = out(f'nwm_{rng}_{c:%Y%m%d%H}_{f}.csv')
    g = g.sort_values('lead_hours')
    pd.DataFrame({'datetime': g.valid_time.dt.strftime('%Y-%m-%dT%H:%M:%SZ'), 'lead_hours': g.lead_hours,
                  'discharge': g.discharge}).to_csv(path, index=False)
    outs.append({'file': path, 'feature_id': int(f), 'site': mapping.get(int(f)), 'leads': int(len(g)),
                 'max_m3s': float(g.discharge.max())})
complete({'output_file': outs[0]['file'], 'files': outs, 'missing_feature_ids': missing, 'range': rng,
          'reference_time': f'{c:%Y-%m-%dT%H}:00Z', 'units': 'm3 s-1', 'time_zone': 'UTC',
          'source': f'NOAA NWM operational {rng} channel_rt, s3://{BUCKET}', **meter.record(est)})
