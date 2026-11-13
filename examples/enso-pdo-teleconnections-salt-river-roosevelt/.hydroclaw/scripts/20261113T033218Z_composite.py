# Phase composites with Welch's t-test (Ropelewski and Halpert 1987): each year's value of the
# season (or, without a season, of each calendar month) is assigned the phase of that season's
# middle month lag_months earlier; the composite is the mean of the warm (cold, positive,
# negative) years minus the mean of the neutral years, tested with scipy.stats.ttest_ind
# (equal_var=False). Input: a series (normally anomalies) and the phase file of teleconnection.phase.
import numpy as np
import pandas as pd
from scipy import stats

p = inputs()


def read_table(key):
    path = p.get(key)
    if not path:
        fail(f"input '{key}' is missing")
    if str(path).lower().endswith(('.nc', '.nc4', '.zarr')):
        fail(f"input '{key}' is a grid; this method reads a series CSV (date and value columns)")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    d.index = pd.to_datetime(d[dc], errors='coerce')
    return d.drop(columns=[dc])


SKIP = {'lat', 'lon', 'latitude', 'longitude', 'elevation', 'elevation_m', 'station', 'site', 'site_no', 'year', 'month'}


def value_column(d, key, prefer=()):
    col = p.get(f'{key}_column') or (p.get('column') if key == 'file' else None)
    if col:
        if col not in d.columns:
            fail(f"input '{key}' has no column '{col}' (columns: {', '.join(map(str, d.columns))})")
        return col
    num = [c for c in d.columns if str(c).lower() not in SKIP and pd.api.types.is_numeric_dtype(d[c])]
    if len(num) == 1:
        return num[0]
    pref = [c for c in num if str(c).lower() in prefer]
    if len(pref) == 1:
        return pref[0]
    # a transform keeps the raw column beside its result (flow_cfs, flow_cfs_anomaly): use the result
    derived = [c for c in num if str(c).lower().endswith(('_anomaly', '_z', '_zscore', '_standardized'))]
    if len(derived) == 1:
        return derived[0]
    fail(f"input '{key}' has {len(num)} value columns ({', '.join(map(str, num))}); give {key}_column")


def monthly(key, prefer=()):
    d = read_table(key)
    col = value_column(d, key, prefer)
    s = pd.to_numeric(d[col], errors='coerce')
    s.index = s.index.to_period('M')
    n = s.groupby(level=0).count()
    s = s.groupby(level=0).mean()   # a monthly file is unchanged; a finer one becomes monthly means
    return s, col, int(n.max()) if len(n) else 0


def season_months(v):
    if v in (None, '', []):
        return None
    if isinstance(v, (list, tuple)):
        return [int(m) for m in v]
    v = str(v).upper().strip()
    if v.replace(',', '').isdigit():
        return [int(m) for m in v.split(',')]
    letters = 'JFMAMJJASOND' * 2
    i = letters.find(v)
    if i < 0 or not 1 <= len(v) <= 12:
        fail(f"season '{v}' is not a run of month initials (e.g. DJF, JJAS) or a list of month numbers")
    return [(i + k) % 12 + 1 for k in range(len(v))]


x, col, _ = monthly('file')
ph_t = read_table('phases')
if 'phase' not in ph_t.columns:
    fail("the phases file has no 'phase' column (write it with teleconnection.phase)")
ph = pd.Series(ph_t['phase'].astype(str).to_numpy(), index=ph_t.index.to_period('M'))
lag = int(p.get('lag_months', 0))
ph.index = ph.index + lag   # the phase lag months earlier, aligned with the value
alpha = float(p.get('alpha', 0.05))
months = season_months(p.get('season'))


def samples():
    if months:
        last = months[-1]
        mid = months[len(months) // 2]
        years = sorted({per.year for per in x.index if per.month == last})
        vals, phs = [], []
        for y in years:
            pers = [pd.Period(year=y - (1 if m > last else 0), month=m, freq='M') for m in months]
            v = x.reindex(pers)
            if v.isna().any():
                continue
            midp = pd.Period(year=y - (1 if mid > last else 0), month=mid, freq='M')
            vals.append(v.mean())
            phs.append(ph.get(midp, 'missing'))
        yield p.get('season') if isinstance(p.get('season'), str) else ','.join(map(str, months)), pd.Series(vals), pd.Series(phs)
    else:
        both = pd.concat([x.rename('v'), ph.rename('ph')], axis=1, join='inner').dropna()
        for m in range(1, 13):
            g = both[both.index.month == m]
            yield 'JFMAMJJASOND'[m - 1] + str(m).zfill(2), g['v'].reset_index(drop=True), g['ph'].reset_index(drop=True)


rows = []
for grp, v, phs in samples():
    neutral = v[phs == 'neutral'].to_numpy(float)
    for lab in sorted(set(phs) - {'neutral', 'missing', 'nan'}):
        a = v[phs == lab].to_numpy(float)
        row = {'group': grp, 'phase': lab, 'n_phase': len(a), 'n_neutral': len(neutral),
               'mean_phase': a.mean() if len(a) else np.nan, 'mean_neutral': neutral.mean() if len(neutral) else np.nan}
        row['composite'] = row['mean_phase'] - row['mean_neutral']
        if len(a) >= 2 and len(neutral) >= 2:
            t = stats.ttest_ind(a, neutral, equal_var=False)
            row.update(t=float(t.statistic), df=float(getattr(t, 'df', np.nan)), p=float(t.pvalue), significant=bool(t.pvalue < alpha))
        else:
            row.update(t=np.nan, df=np.nan, p=np.nan, significant=False)
        rows.append(row)
if not rows:
    fail('no phase other than neutral overlaps the series; check the dates of both inputs')
res = pd.DataFrame(rows)
path = out('composites.csv')
res.round(6).to_csv(path, index=False)
sig = res[res.significant]
complete({'output_file': str(path), 'value_column': col, 'lag_months': lag, 'alpha': alpha,
          'samples': 'season means per year' if months else 'one value per year for each calendar month',
          'significant': [f"{r.group} {r.phase}: {r.composite:+.4g} (p={r.p:.3g})" for r in sig.itertuples()],
          'groups': int(res.group.nunique())})
