# NWS National Water Prediction Service flood categories of a forecast point: action, minor,
# moderate and major stage and flow; the -9999 flag is missing; ft -> m, ft3/s -> m3/s.
# Params: lid (NWS location id, e.g. HNTT2) or site (USGS site number, which NWPS maps to its forecast point).
import pandas as pd
import requests
p = inputs()
lid = str(p.get('lid') or p.get('site') or '').strip().upper()   # NWPS also resolves a USGS site number
if not lid: fail('lid (NWS location id, e.g. HNTT2) or site (USGS site number) is required')
url = f'https://api.water.noaa.gov/nwps/v1/gauges/{lid}'
r = requests.get(url, timeout=60)
if r.status_code == 404: fail(f'NWPS has no gauge {lid}')
r.raise_for_status()
g = r.json()
lid = str(g.get('lid') or lid)   # the forecast point's NWS id, also when a USGS site number was given
flood = g.get('flood') or {}
cats = flood.get('categories') or {}
if not cats: fail(f'NWPS returns no flood categories for {lid}')
su, fu = str(flood.get('stageUnits', 'ft')).lower(), str(flood.get('flowUnits', 'cfs')).lower()
sf = {'ft': 0.3048, 'm': 1.0}.get(su); ff = {'cfs': 0.028316846592, 'kcfs': 28.316846592, 'cms': 1.0}.get(fu)
if sf is None or ff is None: fail(f'Unexpected NWPS units: stage {su}, flow {fu}')
rows = []
for c in ('action', 'minor', 'moderate', 'major'):
    v = cats.get(c) or {}
    st = v.get('stage'); fl = v.get('flow')
    st = None if st is None or st == -9999 else float(st); fl = None if fl is None or fl == -9999 else float(fl)
    rows.append({'category': c, 'stage': None if st is None else round(st * sf, 4), 'discharge': None if fl is None else round(fl * ff, 3),
                 'stage_reported': st, 'stage_units_reported': su, 'flow_reported': fl, 'flow_units_reported': fu})
res = pd.DataFrame(rows)
res.insert(0, 'site', g.get('usgsId')); res.insert(0, 'lid', lid)
path = out(f'flood_categories_{lid}.csv'); res.to_csv(path, index=False)
complete({'output_file': str(path), 'lid': lid, 'usgs_site': g.get('usgsId'), 'name': g.get('name'), 'lat': g.get('latitude'), 'lon': g.get('longitude'),
          'units': {'stage': 'm', 'discharge': 'm3 s-1'}, 'stages_m': dict(zip(res.category, res.stage)), 'retrieved_from': url,
          'retrieved': pd.Timestamp.now(tz='UTC').strftime('%Y-%m-%dT%H:%M:%SZ')})
