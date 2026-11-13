# Richards-Baker flashiness index (Baker et al. 2004) of daily mean discharge:
#   R-B = sum_i |q_i - q_(i-1)| / sum_i q_i
# over the period and for each water year (or year starting in year_start_month). Days are placed on a
# complete daily calendar, so a missing day removes the two differences that touch it instead of joining
# non-adjacent days; years with less than min_coverage of days are reported but flagged.
# Input: file (date, discharge). Params: year_start_month (default 10), min_coverage (default 0.9).
import numpy as np
import pandas as pd
p = inputs()
if not p.get('file'): fail("input 'file' (daily discharge) is missing")
d = pd.read_csv(p['file'])
# the index is unit-free, so discharge in any unit works (discharge in m3/s, or flow_cfs from the USGS daily fetch)
col = 'discharge' if 'discharge' in d else next((c for c in d.columns if c.startswith('discharge') or c.startswith('flow_')), None)
if col is None or 'date' not in d: fail(f'the file needs date and discharge columns (columns: {list(d.columns)})')
q = pd.Series(pd.to_numeric(d[col], errors='coerce').to_numpy(), index=pd.to_datetime(d['date']).dt.tz_localize(None).dt.normalize())
q = q[~q.index.duplicated()].sort_index()
q = q.reindex(pd.date_range(q.index[0], q.index[-1], freq='D'))
if (q < 0).any(): fail('negative discharge values')
dq = q.diff().abs()                      # NaN where either day is missing
def rb(sel):
    num = dq[sel][1:].sum(min_count=1); den = q[sel].sum(min_count=1)
    return float(num / den) if den and den > 0 else np.nan
ysm = int(p.get('year_start_month') or 10); cov = float(p.get('min_coverage') or 0.9)
year = q.index.year + (q.index.month >= ysm).astype(int) if ysm != 1 else q.index.year
rows = []
for y in sorted(set(year)):
    sel = year == y
    rows.append({'year': int(y), 'days': int(sel.sum()), 'days_with_data': int(q[sel].notna().sum()),
                 'flashiness_index': round(rb(sel), 4), 'complete': bool(q[sel].notna().sum() >= cov * (366 if sel.sum() == 366 else 365))})
allsel = np.ones(len(q), dtype=bool)
total = rb(allsel)
res = pd.DataFrame(rows)
res = pd.concat([res, pd.DataFrame([{'year': 'all', 'days': int(len(q)), 'days_with_data': int(q.notna().sum()), 'flashiness_index': round(total, 4), 'complete': bool(q.notna().mean() >= cov)}])], ignore_index=True)
path = out('flashiness_index.csv'); res.to_csv(path, index=False)
ok = res[(res.year != 'all') & res.complete]
complete({'output_file': str(path), 'flashiness_index': round(total, 4), 'start': str(q.index[0].date()), 'end': str(q.index[-1].date()),
          'missing_days': int(q.isna().sum()), 'years': int(len(ok)), 'annual_median': round(float(ok.flashiness_index.median()), 4) if len(ok) else None,
          'annual_min': float(ok.flashiness_index.min()) if len(ok) else None, 'annual_max': float(ok.flashiness_index.max()) if len(ok) else None,
          'year_start_month': ysm, 'definition': 'sum |q_i - q_(i-1)| / sum q_i (Baker et al. 2004)', 'function': 'numpy/pandas diff and sum'})
