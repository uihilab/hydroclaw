# Manual snow-course measurements (SWE and snow depth, about monthly, Jan-Jun) with metloom:
# NRCS snow courses through the AWDB web service (station triplet such as ABY:CA:SNOW;
# SnotelPointData.get_snow_course_data) and CDEC snow courses (three-letter course id;
# CDECPointData.get_snow_course_data). The network follows the dataset (nrcs-snow-courses,
# cdec-snow-courses) or the id's form. Values are converted to mm (SWE, depth) from the units
# metloom reports; the measurement date is kept beside the nominal date (CDEC: first of the month).
import pandas as pd
from metloom.pointdata import CDECPointData, SnotelPointData

p = inputs()
station = str(p.get('station') or '').strip()
if not station:
    fail('station is required: an NRCS snow-course triplet (e.g. ABY:CA:SNOW) or a CDEC course id')
if not (p.get('start') and p.get('end')):
    fail('start and end are required')
ds = p.get('dataset') or ('nrcs-snow-courses' if ':' in station else 'cdec-snow-courses')
if ds == 'nrcs-snow-courses' and len(station.split(':')) != 3:
    fail('NRCS snow courses are named by a triplet such as ABY:CA:SNOW')
cls = SnotelPointData if ds == 'nrcs-snow-courses' else CDECPointData
V = cls.ALLOWED_VARIABLES
el = p.get('elements') or ['SWE', 'SNOWDEPTH']
el = [e.strip().upper() for e in (el if isinstance(el, (list, tuple)) else str(el).split(',')) if e.strip()]
alias = {'WTEQ': 'SWE', 'SNWD': 'SNOWDEPTH'}
el = [alias.get(e, e) for e in el]
bad = [e for e in el if e not in ('SWE', 'SNOWDEPTH')]
if bad:
    fail(f'snow courses report SWE and SNOWDEPTH only, not {bad}')
start, end = pd.Timestamp(p['start']), pd.Timestamp(p['end'])
pt = cls(station, station)
df = pt.get_snow_course_data(start.to_pydatetime(), end.to_pydatetime(), [getattr(V, e) for e in el])
if df is None or len(df) == 0:
    fail(f'no snow-course data for {station} between {start.date()} and {end.date()}')
df = pd.DataFrame(df.reset_index().drop(columns='geometry', errors='ignore'))
t = pd.to_datetime(df['datetime'])
# the survey's nominal date in UTC (CDEC: first of the month; NRCS: the collection date)
res = pd.DataFrame({'date': (t.dt.tz_convert('UTC').dt.tz_localize(None) if t.dt.tz is not None else t).dt.normalize()})
if 'measurementDate' in df:
    res['measurement_date'] = pd.to_datetime(df['measurementDate'], errors='coerce').dt.strftime('%Y-%m-%d')
names = {'SWE': 'snow_water_equivalent_mm', 'SNOWDEPTH': 'snow_depth_mm'}
for e in el:
    name = getattr(V, e).name
    if name not in df:
        continue
    v = pd.to_numeric(df[name], errors='coerce')
    u = df.get(name + '_units', pd.Series([''] * len(df))).astype(str).str.lower().str.replace(' ', '')[v.notna().to_numpy()]  # units of reported values only
    if u.isin(['in', 'inches']).all():
        v = v * 25.4
    elif u.isin(['cm']).all():
        v = v * 10
    elif not u.isin(['mm']).all():
        fail(f'unexpected units for {name}: {sorted(u.unique())}')
    res[names[e]] = v.round(1).to_numpy()
res = res.sort_values('date').drop_duplicates('date')
res = res[(res.date >= start) & (res.date <= end)]
if res.empty:
    fail(f'{station} has no snow-course measurements between {start.date()} and {end.date()}')
res['station'] = station
res['date'] = res['date'].dt.strftime('%Y-%m-%d')
path = out('snow_course.csv')
res.to_csv(path, index=False)
g = pt.metadata
complete({'output_file': str(path), 'station': station, 'dataset': ds, 'rows': len(res), 'start': res.date.iloc[0], 'end': res.date.iloc[-1],
          'lat': float(g.y), 'lon': float(g.x), 'elements': el, 'units': {c: 'mm' for c in names.values() if c in res},
          'source': f'metloom {cls.__name__}.get_snow_course_data'})
