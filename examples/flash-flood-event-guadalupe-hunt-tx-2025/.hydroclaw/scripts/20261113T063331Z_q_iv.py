# USGS continuous (instantaneous) values: discharge 00060, gage height 00065, precipitation 00045,
# from the USGS Water Data OGC API through dataretrieval.waterdata.get_continuous. Times stay in UTC;
# approval status, qualifiers and site coordinates are kept; ft3/s -> m3/s, ft -> m, in -> mm; missing stays missing.
# Params: site or sites, start, end, parameter_code (default 00060), approved_only.
import pandas as pd
from dataretrieval import waterdata
p = inputs()
def as_list(v):
    if v is None or v == '': return []
    return [str(x).strip() for x in (v if isinstance(v, (list, tuple)) else str(v).split(',')) if str(x).strip()]
sites = [s if s.upper().startswith('USGS-') else 'USGS-' + s for s in as_list(p.get('sites') or p.get('site'))]
pcode = str(p.get('parameter_code') or '00060').zfill(5)
start, end = p.get('start'), p.get('end')
if not sites: fail('site is required (USGS site number, e.g. 08165500)')
if not (start and end): fail('start and end are required (ISO 8601, UTC)')
names = {'00060': 'discharge', '00065': 'stage', '00045': 'precipitation'}
if pcode not in names: fail(f'parameter_code {pcode} is not one of 00060 (discharge), 00065 (gage height), 00045 (precipitation)')
var = names[pcode]
t0 = pd.Timestamp(start, tz='UTC') if pd.Timestamp(start).tzinfo is None else pd.Timestamp(start).tz_convert('UTC')
t1 = pd.Timestamp(end, tz='UTC') if pd.Timestamp(end).tzinfo is None else pd.Timestamp(end).tz_convert('UTC')
if len(str(end)) <= 10: t1 = t1 + pd.Timedelta(days=1) - pd.Timedelta(seconds=1)
df, _ = waterdata.get_continuous(monitoring_location_id=sites, parameter_code=pcode,
                                 time=f"{t0.strftime('%Y-%m-%dT%H:%M:%SZ')}/{t1.strftime('%Y-%m-%dT%H:%M:%SZ')}")
if df is None or df.empty: fail(f'No continuous {var} values (parameter {pcode}) for {sites} between {start} and {end}')
df = pd.DataFrame(df.drop(columns='geometry', errors='ignore'))
v = pd.to_numeric(df['value'], errors='coerce'); u = df['unit_of_measure'].astype(str)
factor = {'ft^3/s': 0.028316846592, 'ft3/s': 0.028316846592, 'ft': 0.3048, 'in': 25.4, 'm^3/s': 1.0, 'm': 1.0, 'mm': 1.0}
unknown = sorted(set(u) - set(factor))
if unknown: fail(f'Unexpected units {unknown} for parameter {pcode}; no conversion is defined')
canon = {'discharge': 'm3 s-1', 'stage': 'm', 'precipitation': 'mm'}[var]
t = pd.to_datetime(df['time'], utc=True, errors='coerce')
qual = df['qualifier'].map(lambda q: None if q is None or (isinstance(q, float) and pd.isna(q)) else (','.join(map(str, q)) if isinstance(q, (list, tuple)) else str(q))) if 'qualifier' in df else None
res = pd.DataFrame({'date': t.dt.strftime('%Y-%m-%dT%H:%M:%SZ'), 'site': df['monitoring_location_id'].str.replace('USGS-', '', regex=False),
                    var: v * u.map(factor), f'{var}_reported': v, 'unit_reported': u,
                    'approval_status': df.get('approval_status'), 'qualifier': qual})
res = res.dropna(subset=['date']).sort_values(['site', 'date']).drop_duplicates(['site', 'date']).reset_index(drop=True)
# site coordinates (WGS 84) from the monitoring-location record, so the series can be placed on grids
loc, _ = waterdata.get_monitoring_locations(monitoring_location_id=sites)
if loc is not None and len(loc):
    xy = {str(r.monitoring_location_id).replace('USGS-', ''): (r.geometry.y, r.geometry.x) for r in loc.itertuples() if r.geometry is not None}
    res['lat'] = res['site'].map(lambda s: xy.get(s, (None, None))[0]); res['lon'] = res['site'].map(lambda s: xy.get(s, (None, None))[1])
if p.get('approved_only') in (True, 'true', 'True', 1):
    res = res[res['approval_status'].astype(str).str.lower() == 'approved']
    if res.empty: fail('No approved values in the period; all values are provisional')
if len(set(res.site)) == 1: res = res.drop(columns='site')
path = out(f'{var}_instantaneous.csv'); res.to_csv(path, index=False)
step = pd.to_datetime(res['date']).diff().dt.total_seconds().div(60)
complete({'output_file': str(path), 'variable': var, 'units': canon, 'parameter_code': pcode, 'rows': int(len(res)), 'sites': [s.replace('USGS-', '') for s in sites],
          'start': res['date'].iloc[0], 'end': res['date'].iloc[-1], 'time_zone': 'UTC', 'median_step_minutes': float(step.median()) if len(res) > 1 else None,
          'max_gap_minutes': float(step.max()) if len(res) > 1 else None, 'missing_values': int(res[var].isna().sum()),
          'approval': res['approval_status'].astype(str).value_counts().astype(int).to_dict(), 'maximum': float(res[var].max()),
          'time_of_maximum': res.loc[res[var].idxmax(), 'date'], 'source': 'USGS Water Data OGC API continuous (dataretrieval.waterdata.get_continuous)'})
