import pandas as pd
import numpy as np
import urllib.request
import json

inp = inputs()
pairs = pd.read_csv(inp['file'])
pairs['date'] = pd.to_datetime(pairs['date']).dt.strftime('%Y-%m-%d')
pairs['dt'] = pd.to_datetime(pairs['date'])

ann = pd.read_csv(inp['annual_max'])
ann['date_only'] = pd.to_datetime(ann['date']).dt.strftime('%Y-%m-%d')

storms = pd.read_csv(inp['other'])
storms['time'] = pd.to_datetime(storms['time'])

station_id = str(inp.get('station', '8771450'))
radius_km = float(inp.get('radius_km', 300))
window_days = float(inp.get('window_days', 2))
q = float(inp.get('quantile', 0.95))
decluster_days = int(inp.get('decluster_days', 3))

# Station coordinates (fallback dictionary + NOAA CO-OPS metadata API)
KNOWN_COORDS = {
    '8771450': (29.3100, -94.7933),
    '8729840': (30.4044, -87.2111),
    '8728690': (29.7247, -84.9806)
}
st_lat, st_lon = KNOWN_COORDS.get(station_id, (29.5, -90.0))
try:
    meta_url = f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{station_id}.json"
    with urllib.request.urlopen(meta_url, timeout=10) as resp:
        meta = json.loads(resp.read().decode('utf-8'))
        st = meta['stations'][0]
        st_lat, st_lon = float(st['lat']), float(st['lng'])
except Exception:
    pass

# Identify compound days (both > quantile, declustered to one per decluster_days)
s_thr = pairs['skew_surge_m'].quantile(q)
f_thr = pairs['flow_cfs'].quantile(q)
comp_raw = pairs[(pairs['skew_surge_m'] > s_thr) & (pairs['flow_cfs'] > f_thr)].copy()
comp_raw['score'] = comp_raw['skew_surge_m'].rank(pct=True) + comp_raw['flow_cfs'].rank(pct=True)
comp_raw = comp_raw.sort_values('score', ascending=False)

kept_comp = []
kept_dts = []
for _, row in comp_raw.iterrows():
    if all(abs((row['dt'] - d).days) >= decluster_days for d in kept_dts):
        kept_comp.append(row)
        kept_dts.append(row['dt'])
comp_df = pd.DataFrame(kept_comp).sort_values('dt') if kept_comp else pd.DataFrame(columns=pairs.columns)

# Combine annual_max and compound events
flow_map = dict(zip(pairs['date'], pairs['flow_cfs']))
event_rows = []
for _, r in ann.iterrows():
    d_str = r['date_only']
    event_rows.append({
        'date': d_str,
        'kind': 'annual_max',
        'skew_surge_m': float(r['skew_surge_m']),
        'flow_cfs': float(flow_map.get(d_str, np.nan))
    })
for _, r in comp_df.iterrows():
    event_rows.append({
        'date': r['date'],
        'kind': 'compound',
        'skew_surge_m': float(r['skew_surge_m']),
        'flow_cfs': float(r['flow_cfs'])
    })

events_df = pd.DataFrame(event_rows).sort_values(['date', 'kind']).reset_index(drop=True)

def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dp = np.radians(lat2 - lat1)
    dl = np.radians(lon2 - lon1)
    a = np.sin(dp / 2.0)**2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2.0)**2
    return 2.0 * r * np.arcsin(np.sqrt(a))

if not storms.empty:
    storms['dist_km'] = haversine_km(st_lat, st_lon, storms['lat'].values, storms['lon'].values)
    storms_near = storms[storms['dist_km'] <= radius_km].sort_values('time').copy()
else:
    storms_near = pd.DataFrame()

matched = []
for _, ev in events_df.iterrows():
    ev_time = pd.to_datetime(ev['date']) + pd.Timedelta(hours=12)
    if not storms_near.empty:
        sub = storms_near[
            (storms_near['time'] >= ev_time - pd.Timedelta(days=window_days)) &
            (storms_near['time'] <= ev_time + pd.Timedelta(days=window_days))
        ]
    else:
        sub = pd.DataFrame()
    if not sub.empty:
        idx = sub['dist_km'].idxmin()
        best = sub.loc[idx]
        storm_label = f"{best['name']} ({best['storm_id']})" if best['name'] != 'UNNAMED' else str(best['storm_id'])
        matched.append({
            'date': ev['date'],
            'kind': ev['kind'],
            'skew_surge_m': round(float(ev['skew_surge_m']), 4),
            'flow_cfs': round(float(ev['flow_cfs']), 2) if pd.notna(ev['flow_cfs']) else np.nan,
            'storm': storm_label,
            'distance_km': round(float(best['dist_km']), 2),
            'max_wind_kt': float(best['max_wind_kt']) if pd.notna(best['max_wind_kt']) else np.nan
        })
    else:
        matched.append({
            'date': ev['date'],
            'kind': ev['kind'],
            'skew_surge_m': round(float(ev['skew_surge_m']), 4),
            'flow_cfs': round(float(ev['flow_cfs']), 2) if pd.notna(ev['flow_cfs']) else np.nan,
            'storm': 'None',
            'distance_km': np.nan,
            'max_wind_kt': np.nan
        })

res_df = pd.DataFrame(matched)
out_path = out('events.csv')
res_df.to_csv(out_path, index=False)

ann_tc = res_df[(res_df['kind'] == 'annual_max') & (res_df['storm'] != 'None')]
comp_tc = res_df[(res_df['kind'] == 'compound') & (res_df['storm'] != 'None')]

complete({
    'output_file': out_path,
    'n_annual_max': int((res_df['kind'] == 'annual_max').sum()),
    'n_annual_max_tc': int(len(ann_tc)),
    'n_compound_events': int((res_df['kind'] == 'compound').sum()),
    'n_compound_tc': int(len(comp_tc))
})
