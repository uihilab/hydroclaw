# Space-time matching of storm reports (NCEI Storm Events, UTC) to gauged flood events.
# Space: reports inside the basin polygon (geopandas.sjoin, predicate 'within') or, without a polygon,
# within radius_km of the gage (great-circle distance). Time: a report matches an event when it begins
# between window_hours before the event start and the event end. Inputs: file (events: date = start,
# end, optional peak_time), reports (date, lat, lon, event_id), area (optional GeoJSON).
# Params: window_hours, radius_km, lat, lon (gage, needed without a polygon).
import numpy as np
import pandas as pd
import geopandas as gpd
p = inputs()
for k in ('file', 'reports'):
    if not p.get(k): fail(f"input '{k}' is missing")
ev = pd.read_csv(p['file']); rp = pd.read_csv(p['reports'])
for c in ('date', 'end'):
    if c not in ev: fail(f"the events table needs '{c}' (event start and end, UTC)")
ev['t0'] = pd.to_datetime(ev['date'], utc=True); ev['t1'] = pd.to_datetime(ev['end'], utc=True)
rp['t'] = pd.to_datetime(rp['date'], utc=True)
rp = rp[pd.to_numeric(rp['lat'], errors='coerce').notna() & pd.to_numeric(rp['lon'], errors='coerce').notna()].copy()
if rp.empty: fail('no reports with coordinates')
pts = gpd.GeoDataFrame(rp, geometry=gpd.points_from_xy(rp['lon'].astype(float), rp['lat'].astype(float)), crs='EPSG:4326')
if p.get('area'):
    basin = gpd.read_file(p['area']).to_crs('EPSG:4326')
    inside = gpd.sjoin(pts, basin[['geometry']], predicate='within', how='inner')
    near = rp.loc[inside.index.unique()].copy(); near['distance_km'] = np.nan
    space = 'inside the basin polygon'
else:
    if p.get('lat') is None or p.get('lon') is None: fail('without a basin polygon, the gage lat and lon are needed')
    la, lo = np.radians(float(p['lat'])), np.radians(float(p['lon']))
    a, b = np.radians(rp['lat'].astype(float)), np.radians(rp['lon'].astype(float))
    h = np.sin((a - la) / 2) ** 2 + np.cos(a) * np.cos(la) * np.sin((b - lo) / 2) ** 2
    rp['distance_km'] = 6371.0088 * 2 * np.arcsin(np.sqrt(np.clip(h, 0, 1)))
    r = float(p.get('radius_km') or 25); near = rp[rp['distance_km'] <= r].copy(); space = f'within {r:g} km of the gage'
win = pd.Timedelta(hours=float(p.get('window_hours') or 6))
rows = []; used = set()
for i, e in ev.iterrows():
    m = near[(near['t'] >= e['t0'] - win) & (near['t'] <= e['t1'])]
    used.update(m.index)
    peak = pd.to_datetime(e['peak_time'], utc=True) if 'peak_time' in ev and pd.notna(e.get('peak_time')) else None
    first = m['t'].min() if len(m) else None
    row = {k: v for k, v in e.items() if k not in ('t0', 't1')}
    row.update(reports=int(len(m)), report_ids=';'.join(map(str, m['event_id'])) if 'event_id' in m and len(m) else '',
               first_report=first.strftime('%Y-%m-%dT%H:%M:%SZ') if first is not None else None,
               first_report_minus_peak_hours=round((first - peak) / pd.Timedelta(hours=1), 2) if first is not None and peak is not None else None,
               min_distance_km=round(float(m['distance_km'].min()), 2) if len(m) and m['distance_km'].notna().any() else None)
    rows.append(row)
res = pd.DataFrame(rows)
path = out('events_with_reports.csv'); res.to_csv(path, index=False)
complete({'output_file': str(path), 'events': int(len(res)), 'events_with_reports': int((res['reports'] > 0).sum()),
          'reports_in_area': int(len(near)), 'reports_in_area_matched': int(len(used)), 'reports_in_area_unmatched': int(len(near) - len(used)),
          'space_rule': space, 'window_hours': win / pd.Timedelta(hours=1), 'function': 'geopandas.sjoin' if p.get('area') else 'great-circle distance'})
