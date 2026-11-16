# Observed peaks over a threshold matched to the largest simulated value in a window (Towler et al. 2023).
# Both series are resampled to a common step (hourly or daily means, or the observed step); observed peaks
# above the threshold are found with scipy.signal.find_peaks, with independence by a minimum separation
# (distance: of two peaks closer than min_separation_hours the larger is kept). threshold is a number
# (series units), 'quantile:q' of the observed series over the common period, or 'annual' (the largest
# observed value of each water year starting October). Each observed peak takes the largest simulated value
# within +/- match_window_hours; timing error = simulated minus observed peak time (hours), magnitude error
# = 100 (sim - obs) / obs. A peak is missed when the window holds no simulated value or its maximum sits on
# the window edge (no simulated rise inside the window).
# Inputs: file (observed), simulated; date or datetime column, discharge (or obs_col / sim_col), optional site.
import numpy as np
import pandas as pd
from scipy.signal import find_peaks
from hydroclaw import inputs, out, complete, fail

p = inputs()
for k in ('file', 'simulated'):
    if not p.get(k):
        fail(f"input '{k}' is missing")


def read(path, col, what):
    d = pd.read_csv(path, dtype={'site': str})
    tc = next((c for c in ('datetime', 'date', 'time', 'valid_time') if c in d.columns), None)
    if tc is None:
        fail(f'the {what} file has no date or time column (columns: {", ".join(d.columns)})')
    col = col or 'discharge'
    if col not in d.columns:
        fail(f"the {what} file has no '{col}' column (columns: {', '.join(d.columns)}); give it as {'obs_col' if what == 'observed' else 'sim_col'}")
    t = pd.to_datetime(d[tc].astype(str).str.replace('Z', '', regex=False), errors='coerce')
    x = pd.DataFrame({'t': t, 'v': pd.to_numeric(d[col], errors='coerce'), 'site': d['site'] if 'site' in d.columns else ''})
    return x.dropna(subset=['t'])


obs, sim = read(p['file'], p.get('obs_col'), 'observed'), read(p['simulated'], p.get('sim_col'), 'simulated')
if (obs.site == '').all() or (sim.site == '').all():
    if obs.site.nunique() > 1 or sim.site.nunique() > 1:
        fail('one series has several sites and the other has no site column; cannot pair them')
    obs['site'] = sim['site'] = ''
rs = str(p.get('resample') or 'none').lower()
freq = {'hourly': 'h', 'hour': 'h', '1h': 'h', 'daily': 'D', 'day': 'D', '1d': 'D', 'none': None}.get(rs, 'missing')
if freq == 'missing':
    fail(f"resample must be hourly, daily or none, not '{p.get('resample')}'")
thr_spec = p.get('threshold', 'quantile:0.99')
sep_h = float(p.get('min_separation_hours', 72))
win = pd.Timedelta(hours=float(p.get('match_window_hours', 48)))
wym = int(p.get('water_year_month', 10))
events, summary = [], []
for site in sorted(set(obs.site) & set(sim.site)):
    so = obs[obs.site == site].groupby('t').v.mean().sort_index()
    ss = sim[sim.site == site].groupby('t').v.mean().sort_index()
    if freq:
        so, ss = so.resample(freq).mean(), ss.resample(freq).mean()
    t0, t1 = max(so.index[0], ss.index[0]), min(so.index[-1], ss.index[-1])
    so, ss = so[t0:t1], ss[t0:t1].dropna()
    if so.notna().sum() < 3 or ss.empty:
        fail(f'site {site or "(single)"}: the observed and simulated series do not overlap')
    step = so.index.to_series().diff().median()
    so = so.asfreq(step)   # regular steps, so find_peaks distance is in hours
    x = so.to_numpy(dtype=float)
    filled = np.where(np.isfinite(x), x, np.nanmin(x) - 1.0)
    if str(thr_spec).lower() == 'annual':
        wy = so.index.year + (so.index.month >= wym).astype(int) * (1 if wym > 1 else 0)
        idx = [so.index.get_loc(i) for i in so.groupby(wy).idxmax().dropna()]
        thr = None
    else:
        s = str(thr_spec)
        thr = float(np.nanquantile(x, float(s.split(':', 1)[1]))) if s.startswith('quantile:') else float(s)
        dist = max(1, int(round(pd.Timedelta(hours=sep_h) / step)))
        idx, _ = find_peaks(filled, height=thr, distance=dist)
    for i in idx:
        t, q = so.index[i], x[i]
        w = ss[t - win:t + win].dropna()
        rec = {'site': site, 'peak_time_obs': t, 'peak_obs': q}
        if w.empty or w.idxmax() in (w.index[0], w.index[-1]) and len(w) > 2 and (t - win >= ss.index[0]) and (t + win <= ss.index[-1]):
            rec.update({'peak_time_sim': pd.NaT, 'peak_sim': np.nan, 'timing_error_hours': np.nan, 'magnitude_error_pct': np.nan, 'matched': False})
        else:
            ts = w.idxmax()
            rec.update({'peak_time_sim': ts, 'peak_sim': float(w.max()), 'timing_error_hours': (ts - t) / pd.Timedelta(hours=1),
                        'magnitude_error_pct': 100.0 * (float(w.max()) - q) / q if q else np.nan, 'matched': True})
        events.append(rec)
    e = pd.DataFrame([r for r in events if r['site'] == site])
    mtc = e[e.matched] if len(e) else e
    summary.append({'site': site, 'threshold': thr, 'events': len(e), 'matched': int(len(mtc)), 'missed': int(len(e) - len(mtc)),
                    'timing_error_median_h': float(mtc.timing_error_hours.median()) if len(mtc) else np.nan,
                    'timing_error_mean_abs_h': float(mtc.timing_error_hours.abs().mean()) if len(mtc) else np.nan,
                    'magnitude_error_median_pct': float(mtc.magnitude_error_pct.median()) if len(mtc) else np.nan,
                    'magnitude_error_mean_abs_pct': float(mtc.magnitude_error_pct.abs().mean()) if len(mtc) else np.nan,
                    'step': str(step), 'start': str(t0), 'end': str(t1)})
if not summary:
    fail('the observed and simulated files share no site')
ev = pd.DataFrame(events, columns=['site', 'peak_time_obs', 'peak_obs', 'peak_time_sim', 'peak_sim', 'timing_error_hours', 'magnitude_error_pct', 'matched'])
if ev.empty:
    fail(f'no observed peak above the threshold ({thr_spec}) in the common period')
for c in ('peak_time_obs', 'peak_time_sim'):
    ev[c] = pd.to_datetime(ev[c]).dt.strftime('%Y-%m-%dT%H:%M:%SZ' if freq != 'D' else '%Y-%m-%d')
sm = pd.DataFrame(summary)
if (ev.site == '').all():
    ev, sm = ev.drop(columns='site'), sm.drop(columns='site')
path, spath = out('matched_peaks.csv'), out('matched_peaks_summary.csv')
ev.round(4).to_csv(path, index=False)
sm.round(4).to_csv(spath, index=False)
complete({'output_file': str(path), 'outputs': {'summary': str(spath)}, 'events': int(len(ev)), 'matched': int(ev.matched.sum()),
          'summary': sm.round(3).to_dict(orient='records'), 'threshold': thr_spec, 'min_separation_hours': sep_h,
          'match_window_hours': win / pd.Timedelta(hours=1), 'resample': rs, 'function_used': 'scipy.signal.find_peaks (height, distance)'})
