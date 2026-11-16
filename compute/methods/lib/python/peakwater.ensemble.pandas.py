# Peak water from projected annual glacier runoff (Huss and Hock 2018), per member and scenario, with
# ensemble statistics. Each input table is one run (OGGM glacier_runoff.oggm: year, glacier_volume_km3,
# glacier_area_km2, glacier_runoff_m3, rgi_id, run; PyGEM glacier_runoff.pygem: year, glacier_volume,
# glacier_area, glacier_runoff_m3) or a long table with scenario and member columns. Glaciers are summed
# per year; an OGGM 'historical' run fills the years before its projection run. For each member: the
# annual runoff smoothed by a centred running mean of smoothing_years (11) years, its maximum year (peak
# water) and value, the reference-period mean of the annual runoff, and the first year after the peak when
# the smoothed runoff falls below that mean; volume and area at each horizon relative to their
# reference-period mean. Per scenario: median and range of peak-water years, and per year the ensemble
# quantiles of volume, area and runoff. Scenario comes from a scenario column, else from 'sspNNN' in the
# run name or file name; member is the run name or file stem.
import re
from pathlib import Path

import numpy as np
import pandas as pd
from hydroclaw import inputs, out, complete, fail

p = inputs()
files = p.get('files') or p.get('file') or p.get('geometry')
if isinstance(files, str):
    files = [files]
if not files:
    fail("input 'files' (projection tables, one per run) is missing")
k = int(p.get('smoothing_years', 11))
qs = [float(x) for x in (p.get('quantiles') or [0.05, 0.5, 0.95])]
ref = [int(x) for x in (p.get('reference_period') or [2000, 2019])]
hz = [int(x) for x in (p.get('horizons') or [2050, 2100])]
VAR = {'glacier_runoff': ('glacier_runoff_m3', 'glacier_runoff'), 'glacier_volume': ('glacier_volume_km3', 'glacier_volume'),
       'glacier_area': ('glacier_area_km2', 'glacier_area')}
members = []
for f in files:
    d = pd.read_csv(f)
    if 'year' not in d.columns:
        fail(f'{f} has no year column (columns: {", ".join(d.columns)})')
    cols = {v: next((c for c in names if c in d.columns), None) for v, names in VAR.items()}
    if cols['glacier_runoff'] is None:
        fail(f'{f} has no annual glacier runoff column (glacier_runoff_m3 or glacier_runoff)')
    stem = Path(f).stem
    if 'scenario' in d.columns:
        d['member'] = d['member'].astype(str) if 'member' in d.columns else stem
    elif 'run' in d.columns:
        hist = d[d.run.astype(str).str.lower() == 'historical']
        proj = d[d.run.astype(str).str.lower() != 'historical'].copy()
        if proj.empty:
            fail(f'{f} holds only the historical run')
        proj = pd.concat([hist[~hist.year.isin(proj.year)].assign(run=proj.run.iloc[0]), proj]) if len(hist) else proj
        d = proj.assign(member=proj.run.astype(str))
        d['scenario'] = d.member.str.extract(r'(ssp\d{3})', flags=re.I)[0].fillna(re.search(r'ssp\d{3}', stem, re.I).group(0) if re.search(r'ssp\d{3}', stem, re.I) else 'unknown')
    else:
        m = re.search(r'ssp\d{3}', stem, re.I)
        d = d.assign(scenario=m.group(0).lower() if m else 'unknown', member=stem)
    g = d.groupby(['scenario', 'member', 'year'])[[c for c in cols.values() if c]].agg(lambda s: s.sum(min_count=1)).reset_index()
    g = g.rename(columns={c: v for v, c in cols.items() if c})
    members.append(g)
a = pd.concat(members, ignore_index=True)
if a.duplicated(['scenario', 'member', 'year']).any():
    fail('two inputs give the same scenario, member and year; name the runs or files apart')
rows = []
for (sc, mb), g in a.groupby(['scenario', 'member']):
    g = g.set_index('year').sort_index()
    if (g.index.to_series().diff().dropna() != 1).any():
        fail(f'{sc} {mb}: the annual series has missing years; peak water needs consecutive years')
    sm = g.glacier_runoff.rolling(k, center=True, min_periods=k).mean()
    if sm.notna().sum() == 0:
        fail(f'{sc} {mb}: fewer than {k} years of runoff')
    pk = int(sm.idxmax())
    rr = g.glacier_runoff.loc[ref[0]:ref[1]]
    rec = {'scenario': sc, 'member': mb, 'peak_water_year': pk, 'peak_runoff_smoothed': float(sm.max()),
           'first_year': int(g.index[0]), 'last_year': int(g.index[-1]), 'peak_at_series_edge': bool(pk in (sm.first_valid_index(), sm.last_valid_index()))}
    if rr.notna().sum() == ref[1] - ref[0] + 1:
        rm = float(rr.mean())
        below = sm.loc[pk:][sm.loc[pk:] < rm]
        rec.update({'reference_runoff_mean': rm, 'peak_runoff_rel_reference': float(sm.max()) / rm if rm else np.nan,
                    'year_below_reference': int(below.index[0]) if len(below) else None})
    else:
        rec.update({'reference_runoff_mean': np.nan, 'peak_runoff_rel_reference': np.nan, 'year_below_reference': None})
    for v in ('glacier_volume', 'glacier_area', 'glacier_runoff'):
        if v in g and g[v].notna().any():
            base = g[v].loc[ref[0]:ref[1]].mean()
            for h in hz:
                rec[f'{v}_{h}_rel_reference'] = float(g[v].get(h, np.nan) / base) if base else np.nan
    rows.append(rec)
pm = pd.DataFrame(rows)
sc_rows = []
for sc, g in pm.groupby('scenario'):
    yb = pd.to_numeric(g.year_below_reference, errors='coerce')
    sc_rows.append({'scenario': sc, 'members': len(g), 'peak_water_year_median': float(g.peak_water_year.median()),
                    'peak_water_year_min': int(g.peak_water_year.min()), 'peak_water_year_max': int(g.peak_water_year.max()),
                    'year_below_reference_median': float(yb.median()) if yb.notna().any() else np.nan,
                    'members_below_reference': int(yb.notna().sum())})
ss = pd.DataFrame(sc_rows)
ens = []
for v in ('glacier_volume', 'glacier_area', 'glacier_runoff'):
    if v not in a or a[v].isna().all():
        continue
    q = a.groupby(['scenario', 'year'])[v].quantile(qs).unstack()
    q.columns = [f'{v}_q{int(round(x * 100)):02d}' for x in qs]
    ens.append(q)
en = pd.concat(ens, axis=1).reset_index()
path, spath, epath = out('peak_water_members.csv'), out('peak_water_scenarios.csv'), out('glacier_projection_ensemble.csv')
pm.round(4).to_csv(path, index=False)
ss.round(2).to_csv(spath, index=False)
en.to_csv(epath, index=False)
complete({'output_file': str(path), 'outputs': {'scenarios': str(spath), 'ensemble': str(epath)}, 'members': int(len(pm)),
          'scenarios': ss.round(1).to_dict(orient='records'), 'smoothing_years': k, 'reference_period': ref, 'horizons': hz,
          'quantiles': qs, 'definition': f'peak water = year of maximum of the centred {k}-year running mean of annual runoff (Huss and Hock 2018)',
          'function_used': 'pandas.Series.rolling'})
