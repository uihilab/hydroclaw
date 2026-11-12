# Annual maximum precipitation totals for a set of durations (NOAA Atlas 14 practice, Bonnin et
# al. 2011). Mode "sliding": moving-window totals at the record's native step (unconstrained).
# Mode "fixed": totals over fixed clock intervals, multiplied by constrained-to-unconstrained
# conversion factors. Only the single-interval factor of Hershfield (1961, TP-40), 1.13 for one
# clock hour or one observation day, is applied by default; factors for longer fixed durations
# vary by source and are taken from the conversion_factors parameter when given.
# Years enter only when the fraction of valid steps meets min_coverage; years run from
# year_start_month (1 = calendar year, 10 = US water year, labelled by the ending year).
import numpy as np
import pandas as pd

MODE = __MODE__
p = inputs()
d = pd.read_csv(p['file'])
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'time_utc', 'timestamp')), None)
if dc is None:
    fail("input 'file' has no date or time column")
col = p.get('file_column') or p.get('column')
if not col:
    cand = [c for c in d.columns if str(c) == 'precipitation' or str(c).startswith('precipitation_') or str(c) in ('prcp', 'pr', 'precip_mm', 'prcp_mm')]
    if len(cand) != 1:
        fail(f"give the precipitation column as file_column (columns: {', '.join(map(str, d.columns))})")
    col = cand[0]
unit = 'in' if str(col).endswith('_in') else 'mm'
s = pd.Series(pd.to_numeric(d[col], errors='coerce').to_numpy(), index=pd.to_datetime(d[dc], errors='coerce'))
s = s[s.index.notna()].sort_index()
s = s[~s.index.duplicated()]
step = s.index.to_series().diff().median()
if pd.isna(step) or step <= pd.Timedelta(0):
    fail('cannot infer the time step of the record')
s = s.asfreq(step)   # gaps become NaN steps, so windows across gaps are incomplete
durations = p.get('durations') or ['1h', '2h', '3h', '6h', '12h', '24h', '2d', '3d', '4d', '7d', '10d']
if isinstance(durations, str):
    durations = [x.strip() for x in durations.split(',')]
start_month = int(p.get('year_start_month', 1))
min_cov = float(p.get('min_coverage', 0.85))
user_factors = p.get('conversion_factors') or {}
year = s.index.year + (s.index.month >= start_month).astype(int) * (1 if start_month > 1 else 0)
# coverage: valid steps over the steps in the whole (water) year, so a partial first or last
# year is not counted as complete
first = lambda y: pd.Timestamp(year=int(y) - (1 if start_month > 1 else 0), month=start_month, day=1)
expected = pd.Series({y: (first(y + 1) - first(y)) / step for y in pd.unique(year)})
valid = (s.notna().groupby(year).sum() / expected).clip(upper=1)
keep_years = valid[valid >= min_cov].index
res = pd.DataFrame(index=pd.Index(sorted(keep_years), name='year'))
skipped, factors = [], {}
for dur in durations:
    td = pd.Timedelta(dur)
    n = td / step
    if n < 1 or abs(n - round(n)) > 1e-9:
        skipped.append(f'{dur} (not a whole multiple of the {step} record step)')
        continue
    n = int(round(n))
    if MODE == 'sliding':
        tot = s.rolling(n, min_periods=n).sum()
        f = 1.0
    else:
        # fixed intervals counted from the record start, a window with any missing step dropped
        grp = np.arange(len(s)) // n
        tot = s.groupby(grp).sum(min_count=n)
        tot.index = s.index[::n][:len(tot)]
        f = float(user_factors.get(dur, 1.13 if n == 1 else 1.0))
        factors[dur] = f
    ty = tot.index.year + (tot.index.month >= start_month).astype(int) * (1 if start_month > 1 else 0)
    am = tot.groupby(ty).max().reindex(res.index) * f
    res[f'precipitation_{dur}_{unit}'] = am
res['coverage'] = valid.reindex(res.index).round(4)
if res.drop(columns='coverage').shape[1] == 0:
    fail('no duration is a whole multiple of the record step: ' + '; '.join(skipped))
path = out('annual_maxima.csv')
res.reset_index().to_csv(path, index=False)
note = {'window': 'sliding (unconstrained)' if MODE == 'sliding' else 'fixed intervals with conversion factors'}
if MODE == 'fixed':
    note['conversion_factors'] = factors
    note['factor_source'] = 'Hershfield (1961) 1.13 for a single interval; others 1.0 unless conversion_factors is given'
complete({'output_file': str(path), 'years': int(len(res)), 'years_dropped_for_coverage': int(len(valid) - len(keep_years)),
          'record_step': str(step), 'durations': [c for c in res.columns if c != 'coverage'], 'skipped_durations': skipped,
          'min_coverage': min_cov, 'year_start_month': start_month, **note})
