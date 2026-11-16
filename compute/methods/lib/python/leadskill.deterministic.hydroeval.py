# Skill of deterministic streamflow forecasts by lead time against observations, with persistence as the
# benchmark (Jolliffe and Stephenson 2012). Each forecast value is indexed by issue time (issue_time or
# reference_time column, else valid time minus lead_hours) and lead time, and paired with the observed hourly
# mean at its valid time. Persistence forecasts the observed value at issue time for every lead.
# Per lead bin (lead_hours: bin upper edges; default every lead present): KGE (Gupta et al. 2009) and NSE via
# hydroeval, percent bias, MAE, n pairs; POD, FAR and CSI for the chosen category threshold (an event is a
# value at or above it at the valid time); peak_timing = mean absolute hours between the forecast and the
# observed peak of the issuances whose observed peak falls in that bin, and peak_error = mean percent error
# of those peaks. Persistence gets the same scores (columns prefixed persist_).
# Inputs: file (a forecast CSV; several via files: list, or a folder of CSVs) with datetime or valid_time,
# discharge (value_col) and lead_hours; observed (datetime, discharge); thresholds (category, discharge from
# fetch.flood.thresholds) and category (default minor), or threshold.
import glob
import os

import hydroeval as he
import numpy as np
import pandas as pd
from hydroclaw import inputs, out, complete, fail

p = inputs()
src = p.get('files') or p.get('file')
if not src:
    fail("input 'file' (archived forecasts) is missing")
if isinstance(src, str) and os.path.isdir(src):
    src = sorted(glob.glob(os.path.join(src, '*.csv')))
paths = src if isinstance(src, list) else [s.strip() for s in str(src).split(',') if s.strip()]
if not p.get('observed'):
    fail("input 'observed' (observed series at the forecast point) is missing")
vcol = p.get('value_col') or 'discharge'


def tcol(d, what):
    c = next((c for c in ('datetime', 'valid_time', 'date', 'time') if c in d.columns), None)
    if c is None:
        fail(f'the {what} has no time column (columns: {", ".join(d.columns)})')
    if vcol not in d.columns:
        fail(f"the {what} has no '{vcol}' column (columns: {', '.join(d.columns)}); give value_col")
    return c


parts = []
for f in paths:
    d = pd.read_csv(f)
    c = tcol(d, f'forecast file {os.path.basename(f)}')
    d['valid'] = pd.to_datetime(d[c], utc=True, errors='coerce')
    ic = next((x for x in ('issue_time', 'reference_time') if x in d.columns), None)
    if ic:
        d['issue'] = pd.to_datetime(d[ic], utc=True, errors='coerce')
        d['lead'] = (d.valid - d.issue) / pd.Timedelta(hours=1)
    elif 'lead_hours' in d.columns:
        d['lead'] = pd.to_numeric(d.lead_hours, errors='coerce')
        d['issue'] = d.valid - pd.to_timedelta(d.lead, unit='h')
    else:
        fail(f'forecast file {os.path.basename(f)} needs issue_time, reference_time or lead_hours')
    d['fc'] = pd.to_numeric(d[vcol], errors='coerce')
    parts.append(d[['issue', 'valid', 'lead', 'fc']])
fc = pd.concat(parts).dropna()
fc = fc[fc.lead > 0]
if fc.empty:
    fail('the forecast files hold no values with a positive lead time')

ob = pd.read_csv(p['observed'])
c = tcol(ob, 'observed file')
ob = pd.Series(pd.to_numeric(ob[vcol], errors='coerce').values, index=pd.to_datetime(ob[c], utc=True, errors='coerce')).dropna().sort_index()
# Hourly mean, labelled at the end of the hour, matches NWM's instantaneous-at-the-hour valid times closely
# enough for hourly scoring; sub-hourly gauges are averaged, hourly ones pass through.
hourly = ob.resample('1h', label='right', closed='right').mean().dropna()
fc['obs'] = hourly.reindex(fc.valid.dt.floor('h')).values
fc['persist'] = hourly.reindex(fc.issue.dt.floor('h')).values
fc = fc.dropna(subset=['obs'])
if fc.empty:
    fail('no forecast valid time has an observation: check that the observed series covers the forecast period (UTC)')

thr, cat = None, str(p.get('category') or 'minor').lower()
if p.get('thresholds'):
    th = pd.read_csv(p['thresholds'])
    if not {'category', vcol} <= set(th.columns):
        fail(f'the thresholds table needs category and {vcol} columns')
    row = th[(th.category.str.lower() == cat) & (th[vcol] > -9000)]
    thr = float(row[vcol].iloc[0]) if len(row) else None
elif p.get('threshold') is not None:
    thr, cat = float(p['threshold']), 'threshold'

edges = sorted(float(x) for x in (p.get('lead_hours') or sorted(fc.lead.unique())))
fc['bin'] = pd.cut(fc.lead, [0] + edges, labels=edges, right=True).astype(float)
fc = fc.dropna(subset=['bin'])

# Peaks per issuance (with at least 3 paired steps): forecast and observed maxima and their timing.
pk = []
for iss, g in fc.groupby('issue'):
    if len(g) < 3:
        continue
    fo, oo = g.loc[g.fc.idxmax()], g.loc[g.obs.idxmax()]
    pk.append({'issue_time': iss, 'bin': oo.bin, 'obs_peak': oo.obs, 'fc_peak': fo.fc,
               'peak_error_pct': 100 * (fo.fc - oo.obs) / oo.obs if oo.obs else np.nan,
               'timing_hours': (fo.valid - oo.valid) / pd.Timedelta(hours=1)})
pk = pd.DataFrame(pk)


def scores(sim, obs, pre=''):
    s, o = np.asarray(sim, float), np.asarray(obs, float)
    m = ~(np.isnan(s) | np.isnan(o))
    s, o = s[m], o[m]
    r = {f'{pre}n': int(len(s))}
    if len(s) >= 3 and np.std(o) > 0:
        r[f'{pre}kge'] = float(he.evaluator(he.kge, s, o)[0][0])
        r[f'{pre}nse'] = float(he.evaluator(he.nse, s, o)[0])
    else:
        r[f'{pre}kge'] = r[f'{pre}nse'] = np.nan
    r[f'{pre}pbias'] = float(100 * (s.sum() - o.sum()) / o.sum()) if len(s) and o.sum() else np.nan
    r[f'{pre}mae'] = float(np.abs(s - o).mean()) if len(s) else np.nan
    if thr is not None and len(s):
        h = int(((s >= thr) & (o >= thr)).sum()); mi = int(((s < thr) & (o >= thr)).sum()); fa = int(((s >= thr) & (o < thr)).sum())
        r[f'{pre}pod'] = h / (h + mi) if h + mi else np.nan
        r[f'{pre}far'] = fa / (h + fa) if h + fa else np.nan
        r[f'{pre}csi'] = h / (h + mi + fa) if h + mi + fa else np.nan
        r[f'{pre}hits'], r[f'{pre}misses'], r[f'{pre}false_alarms'] = h, mi, fa
    return r


rows = []
for b, g in fc.groupby('bin'):
    r = {'lead_hours': b, 'issuances': int(g.issue.nunique())}
    r.update(scores(g.fc, g.obs))
    r.update(scores(g.persist, g.obs, 'persist_'))
    q = pk[pk.bin == b] if len(pk) else pk
    r['peak_timing'] = float(q.timing_hours.abs().mean()) if len(q) else np.nan
    r['peak_error'] = float(q.peak_error_pct.mean()) if len(q) else np.nan
    rows.append(r)
tb = pd.DataFrame(rows)
path = out('skill_by_lead_time.csv')
tb.round(4).to_csv(path, index=False)
ppath = out('peaks_by_issuance.csv')
pk.round(4).to_csv(ppath, index=False)
allr = scores(fc.fc, fc.obs)
complete({'output_file': path, 'outputs': {'peaks': ppath}, 'issuances': int(fc.issue.nunique()), 'pairs': int(len(fc)),
          'lead_bins': len(tb), 'category': cat, 'threshold': thr,
          'kge_all': round(allr['kge'], 4) if allr['kge'] == allr['kge'] else None,
          'kge_first_bin': round(float(tb.kge.iloc[0]), 4) if len(tb) and tb.kge.iloc[0] == tb.kge.iloc[0] else None,
          'persist_kge_first_bin': round(float(tb.persist_kge.iloc[0]), 4) if len(tb) and tb.persist_kge.iloc[0] == tb.persist_kge.iloc[0] else None})
