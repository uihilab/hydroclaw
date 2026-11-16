# Exceedance of NWS flood categories (action, minor, moderate, major) by a forecast (or observed) series.
# For each issuance (issue_time or reference_time column, else the issue_time parameter, else valid time
# minus lead_hours of the first step, else the first time) and member, every run of consecutive steps at or
# above a category threshold gives its start, end, duration (end - start + one step) and peak, and the
# hours from issue time to its start. With an observed series, the same is done on the observations inside
# each forecast window, and each issuance and category is a hit, miss, false alarm or correct negative
# (Jolliffe and Stephenson 2012); onset error = forecast minus observed first exceedance (hours). With
# members, the exceedance probability is the fraction of members that exceed.
# Inputs: file (datetime or date, discharge or stage, optional lead_hours, member, issue_time), thresholds
# (category, stage, discharge from fetch.flood.thresholds) or threshold, observed (optional).
# Params: flow_from 'nws_flow' (discharge thresholds, default) or 'nws_stage'; value_col; issue_time; max_gap_hours.
import numpy as np
import pandas as pd
from hydroclaw import inputs, out, complete, fail

p = inputs()
if not p.get('file'):
    fail("input 'file' (forecast or observed series) is missing")
by_stage = str(p.get('flow_from') or 'nws_flow').lower() in ('nws_stage', 'stage')
tcol = 'stage' if by_stage else 'discharge'
vcol = p.get('value_col') or tcol
if p.get('thresholds'):
    th = pd.read_csv(p['thresholds'])
    if not {'category', tcol} <= set(th.columns):
        fail(f'the thresholds table needs category and {tcol} columns (columns: {", ".join(th.columns)})')
    th = th[['category', tcol]].dropna()
    th = th[th[tcol] > -9000]   # NWPS missing flag
elif p.get('threshold') is not None:
    th = pd.DataFrame({'category': ['threshold'], tcol: [float(p['threshold'])]})
else:
    fail('give a thresholds table (fetch.flood.thresholds) or a threshold')
if th.empty:
    fail(f'no category has a {tcol} threshold at this point')
th = th.sort_values(tcol)


def read(path, what):
    d = pd.read_csv(path)
    tc = next((c for c in ('datetime', 'valid_time', 'date', 'time') if c in d.columns), None)
    if tc is None:
        fail(f'the {what} file has no time column (columns: {", ".join(d.columns)})')
    if vcol not in d.columns:
        fail(f"the {what} file has no '{vcol}' column (columns: {', '.join(d.columns)}); give value_col")
    d['t'] = pd.to_datetime(d[tc], utc=True, errors='coerce')
    d['v'] = pd.to_numeric(d[vcol], errors='coerce')
    return d.dropna(subset=['t', 'v']).sort_values('t')


def runs(t, v, thr):
    """Runs of steps with v >= thr; a step below, or a gap longer than max_gap_hours (default 1 h or 1.5 steps), ends a run."""
    if len(t) < 2:
        return []
    step = t.diff().median()
    above = v >= thr
    gap = max(1.5 * step, pd.Timedelta(hours=float(p.get('max_gap_hours', 1))))
    brk = (~above) | (t.diff() > gap)
    rid = brk.cumsum()
    res = []
    for _, g in pd.DataFrame({'t': t, 'v': v})[above].groupby(rid[above]):
        k = g.v.idxmax()
        res.append({'start': g.t.iloc[0], 'end': g.t.iloc[-1], 'duration_hours': (g.t.iloc[-1] - g.t.iloc[0] + step) / pd.Timedelta(hours=1),
                    'peak': float(g.v.max()), 'peak_time': g.t[k]})
    return res


fc = read(p['file'], 'forecast')
if 'issue_time' in fc.columns or 'reference_time' in fc.columns:
    fc['issue'] = pd.to_datetime(fc['issue_time' if 'issue_time' in fc.columns else 'reference_time'], utc=True)
elif p.get('issue_time'):
    fc['issue'] = pd.Timestamp(p['issue_time']).tz_localize('UTC') if pd.Timestamp(p['issue_time']).tzinfo is None else pd.Timestamp(p['issue_time'])
elif 'lead_hours' in fc.columns:
    first = fc.iloc[0]
    fc['issue'] = first.t - pd.Timedelta(hours=float(first.lead_hours))
else:
    fc['issue'] = fc.t.iloc[0]
if 'member' not in fc.columns:
    fc['member'] = 'deterministic'
obs = read(p['observed'], 'observed') if p.get('observed') else None
iso = lambda x: x.strftime('%Y-%m-%dT%H:%M:%SZ') if pd.notna(x) else None
events, table = [], []
for (iss, mem), g in fc.groupby(['issue', 'member']):
    for _, c in th.iterrows():
        rr = runs(g.t.reset_index(drop=True), g.v.reset_index(drop=True), float(c[tcol]))
        for r in rr:
            events.append({'issue_time': iss, 'member': mem, 'source': 'forecast', 'category': c.category, 'threshold': float(c[tcol]), **r,
                           'hours_from_issue': (r['start'] - iss) / pd.Timedelta(hours=1)})
        row = {'issue_time': iss, 'member': mem, 'category': c.category, 'threshold': float(c[tcol]), 'forecast_exceeds': bool(rr),
               'forecast_onset': rr[0]['start'] if rr else pd.NaT, 'time_to_first_exceedance_hours': (rr[0]['start'] - iss) / pd.Timedelta(hours=1) if rr else np.nan,
               'forecast_hours_above': sum(r['duration_hours'] for r in rr), 'forecast_peak': float(g.v.max()), 'window_start': g.t.iloc[0], 'window_end': g.t.iloc[-1]}
        if obs is not None:
            o = obs[(obs.t >= g.t.iloc[0]) & (obs.t <= g.t.iloc[-1])]
            if len(o) < 2:
                row.update({'observed_exceeds': None, 'outcome': 'no observations'})
            else:
                ro = runs(o.t.reset_index(drop=True), o.v.reset_index(drop=True), float(c[tcol]))
                if mem == fc.member.iloc[0]:
                    for r in ro:
                        events.append({'issue_time': iss, 'member': 'observed', 'source': 'observed', 'category': c.category, 'threshold': float(c[tcol]), **r,
                                       'hours_from_issue': (r['start'] - iss) / pd.Timedelta(hours=1)})
                f_, o_ = bool(rr), bool(ro)
                row.update({'observed_exceeds': o_, 'observed_onset': ro[0]['start'] if ro else pd.NaT, 'observed_peak': float(o.v.max()),
                            'outcome': {(True, True): 'hit', (False, True): 'miss', (True, False): 'false alarm', (False, False): 'correct negative'}[(f_, o_)],
                            'onset_error_hours': (rr[0]['start'] - ro[0]['start']) / pd.Timedelta(hours=1) if f_ and o_ else np.nan})
        table.append(row)
ev = pd.DataFrame(events, columns=['issue_time', 'member', 'source', 'category', 'threshold', 'start', 'end', 'duration_hours', 'peak', 'peak_time', 'hours_from_issue'])
tb = pd.DataFrame(table)
prob = tb.groupby(['issue_time', 'category']).forecast_exceeds.mean().rename('exceedance_probability').reset_index()
tb = tb.merge(prob, on=['issue_time', 'category'])
for d in (ev, tb):
    for col in d.columns:
        if pd.api.types.is_datetime64_any_dtype(d[col]):
            d[col] = d[col].map(iso)
path, spath = out('category_exceedance_events.csv'), out('category_exceedance_summary.csv')
ev.round(4).to_csv(path, index=False)
tb.round(4).to_csv(spath, index=False)
first = tb[tb.forecast_exceeds].sort_values('threshold', ascending=False)
complete({'output_file': str(path), 'outputs': {'summary': str(spath)}, 'runs': int(len(ev)), 'issuances': int(fc.issue.nunique()),
          'members': int(fc.member.nunique()), 'threshold_on': tcol, 'categories': dict(zip(th.category, th[tcol].astype(float))),
          'highest_category_forecast': first.category.iloc[0] if len(first) else None,
          'time_to_first_exceedance_hours': {r.category: r.time_to_first_exceedance_hours for r in tb.drop_duplicates('category').itertuples() if pd.notna(r.time_to_first_exceedance_hours)},
          'outcomes': tb.outcome.value_counts().to_dict() if 'outcome' in tb else None, 'function_used': 'pandas groupby over runs above each category'})
