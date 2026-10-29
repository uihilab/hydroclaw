import pandas as pd
import urllib.request

inp = inputs()
start_dt = pd.to_datetime(inp.get('start', '1990-01-01'))
end_dt = pd.to_datetime(inp.get('end', '2023-12-31')) + pd.Timedelta(days=1)

url = "https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2023-051124.txt"
try:
    with urllib.request.urlopen(url, timeout=30) as resp:
        lines = resp.read().decode('utf-8', errors='ignore').splitlines()
except Exception:
    url_fallback = "https://www.nhc.noaa.gov/data/hurdat/hurdat2-1851-2022-050423.txt"
    with urllib.request.urlopen(url_fallback, timeout=30) as resp:
        lines = resp.read().decode('utf-8', errors='ignore').splitlines()

rows = []
curr_id = None
curr_name = None

for line in lines:
    parts = [p.strip() for p in line.split(',')]
    if not parts or len(parts) < 3:
        continue
    if parts[0].startswith('AL') and len(parts[0]) == 8 and len(parts) <= 5:
        curr_id = parts[0]
        curr_name = parts[1]
    elif curr_id is not None and len(parts) >= 8 and len(parts[0]) == 8 and parts[0].isdigit():
        ymd = parts[0]
        yr = int(ymd[:4])
        if yr < start_dt.year - 1 or yr > end_dt.year + 1:
            continue
        hhmm = parts[1].zfill(4)
        dt_str = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:8]} {hhmm[:2]}:{hhmm[2:4]}:00"
        lat_s = parts[4]
        lon_s = parts[5]
        if not lat_s or not lon_s:
            continue
        lat = float(lat_s[:-1]) * (-1.0 if lat_s[-1] == 'S' else 1.0)
        lon = float(lon_s[:-1]) * (-1.0 if lon_s[-1] == 'W' else 1.0)
        wind = float(parts[6]) if parts[6] and parts[6] != '-999' else None
        pres = float(parts[7]) if parts[7] and parts[7] != '-999' else None
        rows.append({
            'storm_id': curr_id,
            'name': curr_name,
            'time': dt_str,
            'lat': lat,
            'lon': lon,
            'max_wind_kt': wind,
            'min_pressure_mb': pres
        })

df = pd.DataFrame(rows)
df['dt'] = pd.to_datetime(df['time'])
df = df[(df['dt'] >= start_dt) & (df['dt'] <= end_dt)].drop(columns=['dt']).reset_index(drop=True)

out_path = out('storms.csv')
df.to_csv(out_path, index=False)

complete({
    'output_file': out_path,
    'n_track_points': int(len(df)),
    'n_storms': int(df['storm_id'].nunique()) if len(df) else 0
})
