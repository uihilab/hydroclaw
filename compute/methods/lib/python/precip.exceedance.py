# Rainfall exceedance of observed accumulations, per duration, from the maximum sliding-window total
# of the observed series at its native step (time-based rolling sums of interval totals).
#   ari: against a precipitation-frequency table (NOAA Atlas 14 PFDS, or precip.idf output). The ARI is
#        interpolated linearly in log(ARI) between the tabulated depths that bracket the accumulation
#        (numpy.interp); outside the table it is reported as below or above the tabulated range. The
#        exceedance ratio is the accumulation over the depth at reference_ari.
#   ffg: against flash flood guidance by duration (IEM ffg_bypoint table); ratio = accumulation / FFG.
# Inputs: file (series with a precipitation column, mm), frequency or ffg (table). Params: durations,
# start, end, reference_ari, min_coverage.
import re
import numpy as np
import pandas as pd
p = inputs()
mode = str(__MODE__ or 'ari')
if not p.get('file'): fail("input 'file' (precipitation series) is missing")
d = pd.read_csv(p['file'])
tc = next((c for c in d.columns if c.lower() in ('date', 'time', 'datetime', 'valid')), None)
if tc is None: fail('the precipitation series has no date column')
pc = 'precipitation' if 'precipitation' in d.columns else next((c for c in d.columns if c.startswith('precipitation') and pd.api.types.is_numeric_dtype(d[c])), None)
if pc is None: fail(f'the series has no precipitation column (columns: {list(d.columns)})')
d[tc] = pd.to_datetime(d[tc], utc=True, errors='coerce')
if 'site' in d.columns and d['site'].nunique() > 1:
    site = p.get('site') or d['site'].iloc[0]; d = d[d['site'].astype(str) == str(site)]
else: site = d['site'].iloc[0] if 'site' in d.columns else None
x = d.set_index(tc)[pc].astype(float).sort_index()
x = x[~x.index.duplicated()]
def utc(v):
    t = pd.Timestamp(v)
    return t.tz_localize('UTC') if t.tzinfo is None else t.tz_convert('UTC')
if p.get('start'): x = x[x.index >= utc(p['start'])]
if p.get('end'): x = x[x.index <= utc(p['end'])]
if x.dropna().empty: fail('no precipitation values in the window')
step = x.index.to_series().diff().median()
mincov = float(p.get('min_coverage') or 0.85)
def hours(label):
    m = re.match(r'^\s*([0-9.]+)\s*-?\s*(min|m|hr|h|hour|day|d)\w*\s*$', str(label).lower())
    if not m: return None
    return float(m.group(1)) * {'min': 1 / 60, 'm': 1 / 60, 'hr': 1, 'h': 1, 'hour': 1, 'day': 24, 'd': 24}[m.group(2)]
def max_accumulation(h):
    win = pd.Timedelta(hours=h)
    if win < step: return None
    s = x.rolling(win).sum(); n = x.notna().astype(int).rolling(win).sum()
    need = mincov * (win / step)
    s = s[n >= need - 1e-9]
    if s.dropna().empty: return None
    t = s.idxmax(); return float(s.max()), t
rows = []
if mode == 'ari':
    if not p.get('frequency'): fail("input 'frequency' (precipitation-frequency table) is missing")
    f = pd.read_csv(p['frequency'])
    dcol = 'duration' if 'duration' in f else None
    rcol = next((c for c in ('return_period_yr', 'return_period', 'ari') if c in f), None)
    vcol = next((c for c in ('depth_mm', 'depth', 'precipitation_mm', 'precipitation') if c in f), None)
    if 'depth_in' in f and vcol is None: f['depth_mm'] = f['depth_in'] * 25.4; vcol = 'depth_mm'
    if not (dcol and rcol and vcol): fail(f'the frequency table needs duration, return period and depth columns (columns: {list(f.columns)})')
    f['hours'] = f['duration_hours'] if 'duration_hours' in f else f[dcol].map(hours)
    ref = float(p.get('reference_ari') or 100)
    durs = p.get('durations') or ['1h', '2h', '3h', '6h', '12h', '24h']
    for lab in ([durs] if isinstance(durs, str) else durs):
        h = hours(lab)
        tab = f[np.isclose(f['hours'], h)].sort_values(rcol)
        if tab.empty: rows.append({'duration': lab, 'duration_hours': h, 'note': 'duration not in the frequency table'}); continue
        acc = max_accumulation(h)
        if acc is None: rows.append({'duration': lab, 'duration_hours': h, 'note': 'window shorter than the series step or too few values'}); continue
        val, t = acc
        dep = tab[vcol].to_numpy(float); ari = tab[rcol].to_numpy(float)
        if val < dep[0]: a, flag = float(ari[0]), 'below_table'
        elif val > dep[-1]: a, flag = float(ari[-1]), 'above_table'
        else: a, flag = float(np.exp(np.interp(val, dep, np.log(ari)))), 'interpolated'
        refdep = tab.loc[np.isclose(tab[rcol], ref), vcol]
        rows.append({'duration': lab, 'duration_hours': h, 'precipitation': round(val, 2), 'end_of_window': t.strftime('%Y-%m-%dT%H:%M:%SZ'),
                     'return_period': round(a, 2), 'return_period_flag': flag,
                     'reference_ari': ref, 'reference_depth': float(refdep.iloc[0]) if len(refdep) else None,
                     'precipitation_exceedance_ratio': round(val / float(refdep.iloc[0]), 3) if len(refdep) else None})
    note = 'ARI interpolated linearly in log(ARI) between bracketing tabulated depths; flags mark values outside the table'
else:
    if not p.get('ffg'): fail("input 'ffg' (flash flood guidance table) is missing")
    g = pd.read_csv(p['ffg'])
    hcol = next((c for c in ('duration_hours', 'hour', 'hours') if c in g), None)
    vcol = next((c for c in g.columns if c.startswith('flash_flood_guidance') or c == 'ffg_mm'), None)
    if not (hcol and vcol): fail(f'the guidance table needs duration (hours) and guidance (mm) columns (columns: {list(g.columns)})')
    for _, r in g.iterrows():
        h = float(r[hcol]); ffg = r[vcol]
        if pd.isna(ffg): rows.append({'duration': f'{h:g}h', 'duration_hours': h, 'note': 'no guidance issued for this duration'}); continue
        acc = max_accumulation(h)
        if acc is None: rows.append({'duration': f'{h:g}h', 'duration_hours': h, 'note': 'window shorter than the series step or too few values'}); continue
        val, t = acc
        rows.append({'duration': f'{h:g}h', 'duration_hours': h, 'precipitation': round(val, 2), 'end_of_window': t.strftime('%Y-%m-%dT%H:%M:%SZ'),
                     'flash_flood_guidance': round(float(ffg), 2), 'precipitation_exceedance_ratio': round(val / float(ffg), 3), 'exceeds': bool(val >= float(ffg))})
    note = 'ratio of the maximum sliding-window accumulation to the guidance of the same duration'
res = pd.DataFrame(rows)
if site is not None: res.insert(0, 'site', site)
path = out(f'precipitation_{mode}_exceedance.csv'); res.to_csv(path, index=False)
summary = {'output_file': str(path), 'mode': mode, 'durations': int(len(res)), 'series_step_minutes': step / pd.Timedelta(minutes=1),
           'window_start': x.index[0].strftime('%Y-%m-%dT%H:%M:%SZ'), 'window_end': x.index[-1].strftime('%Y-%m-%dT%H:%M:%SZ'), 'method': note}
if 'return_period' in res and res['return_period'].notna().any():
    i = res['return_period'].idxmax(); summary.update(max_return_period=float(res.loc[i, 'return_period']), max_return_period_duration=res.loc[i, 'duration'], max_return_period_flag=res.loc[i, 'return_period_flag'])
if 'precipitation_exceedance_ratio' in res and res['precipitation_exceedance_ratio'].notna().any():
    i = res['precipitation_exceedance_ratio'].idxmax(); summary.update(max_ratio=float(res.loc[i, 'precipitation_exceedance_ratio']), max_ratio_duration=res.loc[i, 'duration'])
complete(summary)
