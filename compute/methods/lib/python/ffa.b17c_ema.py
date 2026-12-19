# Bulletin 17C at-site flood frequency (England et al., 2019): EMA log-Pearson Type III, Multiple Grubbs-Beck low-flood
# censoring, station skew weighted with a regional skew.
# Input `file`: annual peaks with a water-year column and a flow column; the peaks file hydro-fetch-usgs writes is read
# as is (water_year, flow_cfs, 0/1 flags less_than, greater_than, historic, regulated), as is a qualifier or peak_cd
# column with NWIS codes 4, 8, 7, 6 or C.
# Parameters: regional_skew and regional_skew_mse (or regional_skew_se, e.g. 0.02 and 0.30 for Maine);
# return_periods (years); perception_thresholds [{start, end, lower, upper}] in flow units (years in a period with no
# peak are censored below its lower bound: historical periods and crest-stage gage bases); exclude_regulated (default
# false); mgbt (default true); bias_correction ('exact', B17C eqs. 7-4/7-5, default; or 'all'); water_year_start /
# water_year_end to restrict the record.
# Writes b17c_return_levels.csv (return_period_yr, aep, flow_cfs, flow_station_skew_cfs, ci_low_cfs, ci_high_cfs at
# the `confidence` level (default 0.90: PeakFQ's 5 % and 95 % limits), log10_variance), b17c_fit.json (moments,
# skews and their MSE, MGBT threshold and low floods) and b17c_ema_representation.csv (each year's interval).
# The algorithm is USGS PeakFQ's (Cohn's emafit.f, peakfqr 8.1.1), ported in _shared/b17c.py and _shared/mgbt.py and
# checked against the PeakFQ 7.3 runs of the Maine data release (Lombard, 2020).
import json
import math

import numpy as np
import pandas as pd

import b17c
import mgbt

p = inputs()
d = pd.read_csv(p['file'])
cols = {str(c).lower(): c for c in d.columns}
wy_col = next((cols[c] for c in ('water_year', 'wy', 'year') if c in cols), None)
q_col = p.get('flow_column') or next((cols[c] for c in ('flow_cfs', 'peak_va', 'peak_flow', 'peak_cfs', 'annual_peak_cfs', 'discharge', 'flow', 'value') if c in cols), None)
if wy_col is None or q_col is None:
    fail(f"the peaks file needs a water-year column and a flow column (columns: {', '.join(map(str, d.columns))})")
code_col = next((cols[c] for c in ('qualifier', 'peak_cd', 'codes') if c in cols), None)


def flag(row, name, codes):
    if name in cols and str(row[cols[name]]).strip() not in ('', '0', 'nan', 'False', 'false'):
        return True
    if code_col is not None:
        raw = str(row[code_col]).upper().replace(',', ' ')
        return any(c in raw.split() or c in raw for c in codes)
    return False


rows = []
for _, r in d.iterrows():
    q = pd.to_numeric(r[q_col], errors='coerce')
    wy = pd.to_numeric(r[wy_col], errors='coerce')
    if pd.isna(wy) or pd.isna(q):
        continue
    rows.append({'water_year': int(wy), 'q': float(q),
                 'less_than': flag(r, 'less_than', ('LESSTHAN', '4')),
                 'greater_than': flag(r, 'greater_than', ('GREATERTHAN', '8')),
                 'historic': flag(r, 'historic', ('HISTORIC', '7')),
                 'regulated': flag(r, 'regulated', ('REGULATED', '6', 'C', 'URBAN'))})
wy0, wy1 = p.get('water_year_start'), p.get('water_year_end')
rows = [r for r in rows if (wy0 is None or r['water_year'] >= int(wy0)) and (wy1 is None or r['water_year'] <= int(wy1))]
excluded = []
if str(p.get('exclude_regulated', 'false')).lower() in ('true', '1', 'yes'):
    excluded = [r['water_year'] for r in rows if r['regulated']]
    rows = [r for r in rows if not r['regulated']]
by_year = {}
for r in rows:  # one peak per water year: the largest
    if r['water_year'] not in by_year or r['q'] > by_year[r['water_year']]['q']:
        by_year[r['water_year']] = r
if len(by_year) < 10:
    fail(f"Bulletin 17C needs at least 10 annual peaks; {len(by_year)} remain")

# Perception thresholds: systematic years see every flow (0, inf) unless the user gives thresholds.
thresholds = p.get('perception_thresholds') or []
if isinstance(thresholds, dict):
    thresholds = [thresholds]


def threshold_for(year):
    for t in thresholds:
        if int(t.get('start', -1e9)) <= year <= int(t.get('end', 1e9)):
            return float(t.get('lower') or 0), float(t['upper']) if t.get('upper') not in (None, '', 'inf') else math.inf
    return 0.0, math.inf


years = sorted(set(by_year) | {y for t in thresholds for y in range(int(t['start']), int(t['end']) + 1)})
rep = []
for y in years:
    t_lo, t_hi = threshold_for(y)
    r = by_year.get(y)
    if r is None:
        if t_lo <= 0:
            continue                                   # a missing year with no threshold carries no information
        lo, hi = 0.0, t_lo                             # not recorded: below the perception threshold
    elif r['less_than']:
        lo, hi = 0.0, r['q']
    elif r['greater_than']:
        lo, hi = r['q'], math.inf
    else:
        lo, hi = r['q'], r['q']
    rep.append({'water_year': y, 'observed': None if r is None else r['q'], 'q_lower': lo, 'q_upper': hi,
                't_lower': t_lo, 't_upper': t_hi, 'historic': bool(r and r['historic']), 'pilf': False})

# Multiple Grubbs-Beck test on the systematic peaks (historical peaks are not tested), as PeakFQ applies it.
pilf = {'klow': 0, 'threshold': 0.0}
if str(p.get('mgbt', 'true')).lower() not in ('false', '0', 'no'):
    sys_peaks = [e['observed'] for e in rep if e['observed'] is not None and not e['historic']]
    pilf = mgbt.mgbt17c(sys_peaks)
    if pilf['klow'] > 0:
        thr = pilf['threshold']
        for e in rep:
            if e['historic']:
                continue
            if e['observed'] is not None and e['observed'] < thr:
                e['q_lower'], e['q_upper'], e['pilf'] = 0.0, thr, True
            e['t_lower'] = max(e['t_lower'], thr)

X = [(b17c.lg(e['q_lower']), b17c.lg(e['q_upper'])) for e in rep]
T = [(b17c.lg(e['t_lower']), b17c.lg(e['t_upper'])) for e in rep]
rg = p.get('regional_skew')
rmse = p.get('regional_skew_mse')
if rmse is None and p.get('regional_skew_se') is not None:
    rmse = float(p['regional_skew_se']) ** 2
f = b17c.fit(X, T, float(rg) if rg is not None else None, float(rmse) if rmse is not None else None,
             n_pilf=pilf['klow'], bias_correction=p.get('bias_correction', 'exact'))

rps = p.get('return_periods') or [2, 5, 10, 25, 50, 100, 200, 500]
if isinstance(rps, str):
    rps = [float(x) for x in rps.split(',')]
m, s, g = f['weighted']
ms, ss, gs = f['station']
table = pd.DataFrame({'return_period_yr': [float(t) for t in rps]})
table['aep'] = 1.0 / table['return_period_yr']
table['flow_cfs'] = [round(10 ** b17c.quantile(m, s, g, a), 4) for a in table['aep']]
table['flow_station_skew_cfs'] = [round(10 ** b17c.quantile(ms, ss, gs, a), 4) for a in table['aep']]
# Confidence limits (Cohn et al., 2001, PeakFQ's var_emab): coverage 0.90 gives PeakFQ's 5 % and 95 % limits, with the
# weighted skew's regional MSE when the skew is weighted.
level = float(p.get('confidence', 0.9) or 0.9)
ci_note = None
try:
    ci = b17c.confidence_limits(m, s, g, T, list(table['aep']), regional_skew_mse=float(rmse) if (rmse and f['skew_option'] == 'weighted') else None,
                                n_pilf=pilf['klow'], coverage=level)
    table['ci_low_cfs'] = [round(10 ** lo, 4) for _, lo, _, _ in ci]
    table['ci_high_cfs'] = [round(10 ** hi, 4) for _, _, hi, _ in ci]
    table['log10_variance'] = [round(v, 6) for _, _, _, v in ci]
except Exception as e:  # noqa: BLE001 - a fit without limits is still reported, and says why
    table['ci_low_cfs'] = np.nan
    table['ci_high_cfs'] = np.nan
    ci_note = f'confidence limits could not be computed: {e}'
path = out('b17c_return_levels.csv')
table.to_csv(path, index=False)
rep_path = out('b17c_ema_representation.csv')
pd.DataFrame(rep).to_csv(rep_path, index=False)

fit = {'method': 'Bulletin 17C EMA with MGB low-outlier test (PeakFQ algorithm)', 'years': f['years'],
       'water_years': [rep[0]['water_year'], rep[-1]['water_year']],
       'pilfs': pilf['klow'], 'pilf_threshold_cfs': pilf['threshold'] or None,
       'station': {'mean_log10': round(ms, 4), 'sd_log10': round(ss, 4), 'skew': round(gs, 3)},
       'weighted': {'mean_log10': round(m, 4), 'sd_log10': round(s, 4), 'skew': round(g, 3)},
       'skew_option': f['skew_option'], 'regional_skew': rg, 'regional_skew_mse': rmse,
       'station_skew_mse': round(f['station_skew_mse'], 4), 'station_skew_mse_method': f['mse_method'],
       'bias_correction': p.get('bias_correction', 'exact'), 'perception_thresholds': thresholds,
       'excluded_regulated_years': excluded, 'historic_peaks': [e['water_year'] for e in rep if e['historic']]}
fit_path = out('b17c_fit.json')
with open(fit_path, 'w') as fh:
    json.dump(fit, fh, indent=1)
fit['confidence_level'] = level
notes = [ci_note] if ci_note else []
if fit['historic_peaks'] and not thresholds:
    notes.append('historic peaks are used as exact values without a historical period; give perception_thresholds '
                 'for the historical period to use them as Bulletin 17C intends')
complete({'output_file': str(path), 'files': [str(path), str(rep_path), str(fit_path)],
          'quantiles_cfs': dict(zip([f"{t:g}-yr" for t in table['return_period_yr']], table['flow_cfs'])),
          **{k: fit[k] for k in ('years', 'water_years', 'pilfs', 'pilf_threshold_cfs', 'station', 'weighted', 'skew_option',
                                 'station_skew_mse', 'station_skew_mse_method')},
          'confidence_level': level, 'method': fit['method'],
          'confidence_limits': 'not computed' if ci_note else f'{level:.0%} limits, Cohn et al. (2001) as in PeakFQ',
          'ci_100yr_cfs': ([float(table.loc[table['return_period_yr'] == 100, c].iloc[0]) for c in ('ci_low_cfs', 'ci_high_cfs')]
                           if (100.0 in set(table['return_period_yr']) and not ci_note) else None),
          'notes': notes})
