# Daily snow-sensor data from the California Data Exchange Center (CDEC) with metloom
# (CDECPointData.get_daily_data): snow water content (sensor 3, or 82 revised), snow depth (18),
# accumulated precipitation (2) and mean air temperature (30) at snow-pillow stations named by
# their three-letter id (e.g. GIN, TNY). Units are converted from those CDEC reports (inches,
# degF) to mm and degC; daily precipitation is the difference of the accumulated gauge, with
# negative steps (resets, gauge noise) set missing.
import pandas as pd
from metloom.pointdata import CDECPointData

p = inputs()
station = str(p.get('station') or '').strip().upper()
if not station or ':' in station:
    fail('station must be a CDEC station id such as TNY')
if not (p.get('start') and p.get('end')):
    fail('start and end are required')
V = CDECPointData.ALLOWED_VARIABLES
cols = {'SWE': (V.SWE, 'snow_water_equivalent_mm'), 'SNOWDEPTH': (V.SNOWDEPTH, 'snow_depth_mm'),
        'PRECIPITATIONACCUM': (V.PRECIPITATIONACCUM, 'precipitation_cumulative_mm'), 'TEMPAVG': (V.TEMPAVG, 'air_temperature_c')}
alias = {'WTEQ': 'SWE', 'SNWD': 'SNOWDEPTH', 'PREC': 'PRECIPITATIONACCUM', 'TAVG': 'TEMPAVG'}
el = p.get('elements') or list(cols)
el = [alias.get(e.strip().upper(), e.strip().upper()) for e in (el if isinstance(el, (list, tuple)) else str(el).split(',')) if e.strip()]
bad = [e for e in el if e not in cols]
if bad:
    fail(f'elements not served here: {bad} (use {list(cols)})')
start, end = pd.Timestamp(p['start']), pd.Timestamp(p['end'])
pt = CDECPointData(station, station)
df = pt.get_daily_data((start - pd.Timedelta(days=1)).to_pydatetime(), end.to_pydatetime(), [cols[e][0] for e in el])
if df is None or len(df) == 0:
    fail(f'no CDEC daily data for {station} between {start.date()} and {end.date()}')
df = pd.DataFrame(df.reset_index().drop(columns='geometry', errors='ignore'))
t = pd.to_datetime(df['datetime'])
t = t.dt.tz_convert('Etc/GMT+8').dt.tz_localize(None) if t.dt.tz is not None else t
res = pd.DataFrame({'date': t.dt.normalize()})
for e in el:
    name = cols[e][0].name
    if name not in df:
        continue
    v = pd.to_numeric(df[name], errors='coerce')
    u = df.get(name + '_units', pd.Series([''] * len(df))).astype(str).str.lower().str.replace(' ', '')[v.notna().to_numpy()]  # units of reported values only
    if u.isin(['degf']).all():
        v = (v - 32) * 5 / 9
    elif u.isin(['in', 'inches']).all():
        v = v * 25.4
    elif not u.isin(['degc', 'mm']).all():
        fail(f'unexpected units for {name}: {sorted(u.unique())}')
    res[cols[e][1]] = v.round(2).to_numpy()
res = res.sort_values('date').drop_duplicates('date').reset_index(drop=True)
if 'precipitation_cumulative_mm' in res:
    pr = res['precipitation_cumulative_mm'].diff()
    pr[(pr < 0) | (res['date'].diff() != pd.Timedelta(days=1))] = float('nan')
    res['precipitation_mm'] = pr.round(2)
res = res[(res.date >= start) & (res.date <= end)]
if res.empty:
    fail(f'CDEC {station} has no data between {start.date()} and {end.date()}')
res['station'] = station
res['date'] = res['date'].dt.strftime('%Y-%m-%d')
path = out('cdec_daily.csv')
res.to_csv(path, index=False)
g = pt.metadata
complete({'output_file': str(path), 'station': station, 'rows': len(res), 'start': res.date.iloc[0], 'end': res.date.iloc[-1],
          'missing_days': int((end - start).days + 1 - len(res)), 'lat': float(g.y), 'lon': float(g.x), 'elements': el,
          'source': 'CDEC daily data (metloom.pointdata.CDECPointData.get_daily_data)'})
