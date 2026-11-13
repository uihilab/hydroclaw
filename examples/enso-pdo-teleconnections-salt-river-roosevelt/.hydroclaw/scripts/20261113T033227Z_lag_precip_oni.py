# Lagged Pearson correlation with the effective sample size of Bretherton et al. (1999): the index
# is shifted lag months earlier (the index leads) and correlated with the variable over common
# months (only the season's months when season is given); the p-value uses
# n_eff = n (1 - r1x r1y) / (1 + r1x r1y) from the lag-1 autocorrelations of both series
# (xskillscore.pearson_r_eff_p_value). The naive p-value is reported beside it.
import numpy as np
import pandas as pd
import xarray as xr
import xskillscore as xs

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
idx, icol, _ = monthly('index', prefer=('value', 'index', 'oni', 'pdo', 'nao', 'anom'))
lags = p.get('lags', [0, 1, 2, 3, 6])
lags = [int(l) for l in (str(lags).strip('[]').split(',') if not isinstance(lags, (list, tuple)) else lags)]
alpha = float(p.get('alpha', 0.05))
months = season_months(p.get('season'))
rows = []
for lag in lags:
    il = idx.copy()
    il.index = il.index + lag
    both = pd.concat([x.rename('x'), il.rename('i')], axis=1, join='inner').dropna()
    if months:
        both = both[both.index.month.isin(months)]
    if len(both) < 10:
        rows.append({'lag_months': lag, 'n': len(both)})
        continue
    a = xr.DataArray(both['i'].to_numpy(float), dims='time')
    b = xr.DataArray(both['x'].to_numpy(float), dims='time')
    pe = float(xs.pearson_r_eff_p_value(a, b, dim='time'))
    rows.append({'lag_months': lag, 'n': len(both), 'r': float(xs.pearson_r(a, b, dim='time')),
                 'n_eff': float(xs.effective_sample_size(a, b, dim='time')), 'p_eff': pe,
                 'p_naive': float(xs.pearson_r_p_value(a, b, dim='time')), 'significant': bool(pe < alpha),
                 'start': str(both.index[0]), 'end': str(both.index[-1])})
res = pd.DataFrame(rows)
if 'r' not in res:
    fail('fewer than 10 common months at every lag; check the dates of both inputs')
path = out('lagged_correlation.csv')
res.round(6).to_csv(path, index=False)
best = res.loc[res.r.abs().idxmax()]
complete({'output_file': str(path), 'value_column': col, 'index_column': icol, 'season': p.get('season'), 'alpha': alpha,
          'by_lag': {int(r.lag_months): {'r': round(r.r, 3), 'n_eff': round(r.n_eff, 1), 'p_eff': round(r.p_eff, 4)} for r in res.dropna(subset=['r']).itertuples()},
          'strongest': {'lag_months': int(best.lag_months), 'r': round(float(best.r), 3), 'p_eff': round(float(best.p_eff), 4)},
          'xskillscore_version': xs.__version__})
