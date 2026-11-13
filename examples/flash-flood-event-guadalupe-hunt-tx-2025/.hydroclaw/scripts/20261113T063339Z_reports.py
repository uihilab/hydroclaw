# NOAA NCEI Storm Events Database: the latest details file of each year in the period, filtered by
# event type, state and bounding box. BEGIN/END times are local standard time with the offset in
# CZ_TIMEZONE (e.g. CST-6); they are converted to UTC. Damage strings (10.00K, 1.5M, 2B) become US dollars.
# Params: start, end, event_types (default Flash Flood), state, bbox.
import re
import numpy as np
import pandas as pd
from urllib.request import urlopen
p = inputs()
if not (p.get('start') and p.get('end')): fail('start and end are required')
t0 = pd.Timestamp(p['start']).tz_localize(None) if pd.Timestamp(p['start']).tzinfo else pd.Timestamp(p['start'])
t1 = pd.Timestamp(p['end']).tz_localize(None) if pd.Timestamp(p['end']).tzinfo else pd.Timestamp(p['end'])
if len(str(p['end'])) <= 10: t1 = t1 + pd.Timedelta(days=1)
types = p.get('event_types') or ['Flash Flood']
types = [types] if isinstance(types, str) else list(types)
state = str(p['state']).upper() if p.get('state') else None
bbox = p.get('bbox')
if isinstance(bbox, str): bbox = [float(x) for x in bbox.split(',')]
BASE = 'https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/'
listing = urlopen(BASE, timeout=120).read().decode()
frames = []; files = []
for y in range(t0.year, t1.year + 1):
    names = sorted(set(re.findall(rf'StormEvents_details-ftp_v1\.0_d{y}_c(\d{{8}})\.csv\.gz', listing)))
    if not names: fail(f'No Storm Events details file for {y} in {BASE} (the latest months lag by about 75 days)')
    name = f'StormEvents_details-ftp_v1.0_d{y}_c{names[-1]}.csv.gz'
    files.append(name)
    d = pd.read_csv(BASE + name, compression='gzip', low_memory=False)
    d = d[d['EVENT_TYPE'].isin(types)]
    if state: d = d[d['STATE'].str.upper() == state]
    frames.append(d)
d = pd.concat(frames, ignore_index=True)
if d.empty: fail(f'No {types} reports{" in " + state if state else ""} in {files}')
def local_to_utc(dt, tz):
    t = pd.to_datetime(dt, format='%d-%b-%y %H:%M:%S', errors='coerce')
    off = tz.astype(str).str.extract(r'([+-]?\d+)$')[0].astype(float)
    return t - pd.to_timedelta(off, unit='h')
d['begin_utc'] = local_to_utc(d['BEGIN_DATE_TIME'], d['CZ_TIMEZONE'])
d['end_utc'] = local_to_utc(d['END_DATE_TIME'], d['CZ_TIMEZONE'])
d = d[(d['end_utc'] >= t0) & (d['begin_utc'] < t1)]
lat = pd.to_numeric(d['BEGIN_LAT'], errors='coerce'); lon = pd.to_numeric(d['BEGIN_LON'], errors='coerce')
no_coords = int((lat.isna() | lon.isna()).sum())
if bbox:
    w, s, e, n = map(float, bbox)
    d = d[(lon >= w) & (lon <= e) & (lat >= s) & (lat <= n)]
if d.empty: fail('No reports inside the period and area')
def dollars(x):
    m = re.match(r'^\s*([0-9.]+)\s*([KMB]?)\s*$', str(x))
    return float(m.group(1)) * {'': 1, 'K': 1e3, 'M': 1e6, 'B': 1e9}[m.group(2)] if m else np.nan
res = pd.DataFrame({'date': d['begin_utc'].dt.strftime('%Y-%m-%dT%H:%M:%SZ'), 'end': d['end_utc'].dt.strftime('%Y-%m-%dT%H:%M:%SZ'),
    'event_id': d['EVENT_ID'], 'episode_id': d['EPISODE_ID'], 'event_type': d['EVENT_TYPE'], 'state': d['STATE'], 'cz_type': d['CZ_TYPE'], 'cz_name': d['CZ_NAME'],
    'wfo': d['WFO'], 'lat': d['BEGIN_LAT'], 'lon': d['BEGIN_LON'], 'end_lat': d['END_LAT'], 'end_lon': d['END_LON'], 'flood_cause': d.get('FLOOD_CAUSE'),
    'deaths_direct': d['DEATHS_DIRECT'], 'injuries_direct': d['INJURIES_DIRECT'], 'damage_property_usd': d['DAMAGE_PROPERTY'].map(dollars),
    'damage_crops_usd': d['DAMAGE_CROPS'].map(dollars), 'local_time_zone': d['CZ_TIMEZONE'], 'source': d['SOURCE'],
    'episode_narrative': d['EPISODE_NARRATIVE'], 'event_narrative': d['EVENT_NARRATIVE']}).sort_values('date')
path = out('storm_events.csv'); res.to_csv(path, index=False)
complete({'output_file': str(path), 'reports': int(len(res)), 'episodes': int(res.episode_id.nunique()), 'event_types': types, 'state': state,
          'files': files, 'time_zone': 'UTC (converted from CZ_TIMEZONE)', 'reports_without_coordinates_before_bbox': no_coords,
          'deaths_direct': int(res.deaths_direct.sum()), 'start': res.date.iloc[0], 'end': res.date.iloc[-1], 'source': BASE})
