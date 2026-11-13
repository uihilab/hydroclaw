# HydroClaw library script: urban.rational.peak (capability urban.runoff.rational).
# Rational method Q = Cf C i A / 3.6 (Q m3/s, i mm/h, A km2): i is the frequency depth for a duration
# equal to the time of concentration divided by Tc, read from the precipitation-frequency table by
# log-log interpolation between tabulated durations; Cf is the frequency factor (1.0 up to 10 yr, 1.1 for
# 25, 1.2 for 50, 1.25 for 100 yr) with Cf C capped at 1.
import re
import numpy as np
import pandas as pd

p = inputs()


def keyed(key, var, required=True):
    v = p.get(key)
    if not v:
        if required:
            fail(f"input '{key}' is missing")
        return None
    d = pd.read_csv(v, dtype={'site': str})
    if 'site' not in d.columns:
        d.insert(0, 'site', str(p.get('site_id') or 'basin'))
    d['site'] = d['site'].astype(str)
    c = [c for c in d.columns if c == var or c.startswith(var + '_')]
    if not c:
        fail(f"input '{key}' has no {var} column")
    return d.set_index('site'), c[0]


def minutes(v):
    m = re.match(r'^\s*([0-9.]+)\s*-?\s*(min|minute|minutes|hr|hour|hours|h|day|days|d)\b', str(v).lower())
    if not m:
        return np.nan
    x, u = float(m.group(1)), m.group(2)
    return x if u.startswith('min') else x * 60 if u.startswith('h') else x * 1440


idf = pd.read_csv(p['file'], dtype={'site': str})
cols = {c.lower(): c for c in idf.columns}
if 'duration_min' in cols:
    idf['_min'] = pd.to_numeric(idf[cols['duration_min']], errors='coerce')
elif 'duration_h' in cols:
    idf['_min'] = pd.to_numeric(idf[cols['duration_h']], errors='coerce') * 60
elif 'duration' in cols:
    idf['_min'] = idf[cols['duration']].map(minutes)
else:
    fail("the precipitation-frequency table needs a duration column")
rp_col = next((cols[c] for c in ('return_period_yr', 'return_period', 'ari_yr', 'ari') if c in cols), None)
if rp_col is None:
    fail('the precipitation-frequency table needs return_period_yr')
dep = next((c for c in idf.columns if re.match(r'^(depth|precipitation)(_|$)', c.lower())), None)
if dep is None:
    fail('the precipitation-frequency table needs a depth column (depth_mm, depth_in or precipitation)')
scale = 25.4 if re.search(r'_in(ch(es)?)?$', dep.lower()) else 1.0
idf['_mm'] = pd.to_numeric(idf[dep], errors='coerce') * scale
idf['_rp'] = pd.to_numeric(idf[rp_col], errors='coerce')
area, ac = keyed('site', 'drainage_area')
tc, tcc = keyed('tc', 'time_of_concentration')
if len(area) == 1 and len(tc) == 1:
    tc.index = area.index
wanted = p.get('return_periods')
rps = sorted({float(x) for x in (wanted if isinstance(wanted, list) else [wanted])}) if wanted is not None else sorted(idf['_rp'].dropna().unique())
use_cf = str(p.get('frequency_factor', True)).lower() not in ('false', '0', 'no')
rows = []
for s in area.index:
    if s not in tc.index:
        fail(f'no time of concentration for {s}')
    A = float(area.loc[s, ac])
    T = float(tc.loc[s, tcc]) * 60
    if 'runoff_coefficient' in area.columns:
        C = float(area.loc[s, 'runoff_coefficient'])
    elif p.get('runoff_coefficient') is not None:
        C = float(p['runoff_coefficient'])
    else:
        fail(f'no runoff coefficient for {s}: give runoff_coefficient or a runoff_coefficient column in the site table')
    tab = idf[idf['site'].astype(str) == s] if 'site' in idf.columns else idf
    for rp in rps:
        g = tab[np.isclose(tab['_rp'], rp)].dropna(subset=['_min', '_mm']).sort_values('_min')
        if g.empty:
            fail(f'no frequency depths for {rp:g} years at {s}')
        if T < g['_min'].min() * (1 - 1e-6) or T > g['_min'].max() * (1 + 1e-6):
            fail(f'Tc of {T:.1f} min at {s} lies outside the tabulated durations ({g["_min"].min():g}-{g["_min"].max():g} min)')
        depth = float(np.exp(np.interp(np.log(T), np.log(g['_min'].to_numpy()), np.log(g['_mm'].to_numpy())))) if len(g) > 1 else float(g['_mm'].iloc[0])
        i = depth / (T / 60)
        cf = (1.25 if rp >= 100 else 1.2 if rp >= 50 else 1.1 if rp >= 25 else 1.0) if use_cf else 1.0
        cc = min(cf * C, 1.0)
        rows.append({'site': s, 'return_period_yr': rp, 'time_of_concentration_min': T, 'intensity_mm_h': i,
                     'runoff_coefficient': C, 'frequency_factor': cf, 'drainage_area_km2': A, 'discharge': cc * i * A / 3.6})
res = pd.DataFrame(rows)
path = out('rational_peak.csv')
res.to_csv(path, index=False)
complete({'output_file': path, 'rows': len(res), 'sites': int(res['site'].nunique()),
          'max_discharge_m3s': float(res['discharge'].max()), 'method': 'rational method Q = Cf C i A'})
