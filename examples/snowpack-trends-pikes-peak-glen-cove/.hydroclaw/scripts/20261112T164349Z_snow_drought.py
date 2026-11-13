# SWE against its climatology. MODE (set per library entry):
#   percentile  daily SWE percentile rank and percent of median against the same calendar day of
#               the base-period years (NRCS normals practice: water years 1991-2020, 1 Oct 1990-30 Sep 2020, by default)
#   drought     warm or dry snow drought per water year (Harpold et al. 2017; Hatchett and McEvoy
#               2018): SWE on the assessment date (or the water-year peak) below a percentile of the
#               base period is a snow drought; it is warm when water-year-to-date precipitation is
#               at or above its percentile threshold and dry when below.
# Inputs: file = daily CSV with a date column and SWE (snow_water_equivalent[_mm|_in|_cm|_m], swe,
# wteq); precip (drought) = daily precipitation, or a precipitation column of file. Columns can be
# given as snow_water_equivalent_column and precipitation_column. Params: base_start (1990-10-01),
# base_end (2020-09-30), year_start_month (10), min_years (10), percentile_kind (mean), date (04-01,
# or 'peak'), swe_threshold_percentile (50), precip_threshold_percentile (50), min_coverage (0.9).
import numpy as np
import pandas as pd
from scipy.stats import percentileofscore

MODE = "drought"
p = inputs()
ALIASES = {'snow_water_equivalent': ['swe', 'wteq'], 'precipitation': ['precip', 'prcp', 'ppt']}
TO_MM = {'mm': 1.0, 'cm': 10.0, 'm': 1000.0, 'in': 25.4, 'inches': 25.4}


def table(key):
    path = p.get(key)
    if not path:
        fail(f"input '{key}' is missing; this method reads it")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    d[dc] = pd.to_datetime(d[dc].astype(str).str[:10], errors='coerce')
    return d.dropna(subset=[dc]).drop_duplicates(dc).set_index(dc).sort_index()


def column(d, var, key):
    cols = [str(c) for c in d.columns]
    given = p.get(f'{var}_column')
    names = [var] + ALIASES[var]
    pick, unit = None, ''
    if given:
        if given not in cols:
            fail(f"input '{key}' has no column '{given}'")
        pick = given
        unit = next((given.lower()[len(n) + 1:] for n in names if given.lower().startswith(n + '_') and given.lower()[len(n) + 1:] in TO_MM), '')
    else:
        for n in names:
            exact = [c for c in cols if c.lower() == n]
            if exact:
                pick = exact[0]
                break
            suff = [c for c in cols if c.lower().startswith(n + '_') and c.lower()[len(n) + 1:] in TO_MM]
            if len(suff) == 1:
                pick, unit = suff[0], suff[0].lower()[len(n) + 1:]
                break
    if pick is None:
        fail(f"input '{key}' has no {var} column (columns: {', '.join(cols)}); give {var}_column")
    v = pd.to_numeric(d[pick], errors='coerce') * (TO_MM[unit] if unit else 1.0)
    return v.asfreq('D'), pick


m0 = int(p.get('year_start_month') or 10)
base_start = pd.Timestamp(p.get('base_start') or '1990-10-01')
base_end = pd.Timestamp(p.get('base_end') or '2020-09-30')
min_years = int(p.get('min_years') or 10)
kind_pct = p.get('percentile_kind') or 'mean'
min_cov = float(p.get('min_coverage') or 0.9)


def water_year(idx):
    return idx.year + (idx.month >= m0).astype(int) if m0 > 1 else idx.year


def month_day(idx):
    # 29 February is compared with 28 February of the base years
    md = idx.strftime('%m-%d')
    return np.where(md == '02-29', '02-28', md)


d = table('file')
swe, sc = column(d, 'snow_water_equivalent', 'file')
base = swe[(swe.index >= base_start) & (swe.index <= base_end)]
if base.dropna().empty:
    fail(f'no SWE values in the base period {base_start.date()} to {base_end.date()}')

if MODE == 'percentile':
    bmd = pd.Series(month_day(base.index), index=base.index)
    groups = {k: g.dropna().to_numpy() for k, g in base.groupby(bmd.to_numpy())}
    clim = pd.DataFrame({k: {'n_years': len(v), 'median_mm': np.median(v) if len(v) else np.nan, 'mean_mm': v.mean() if len(v) else np.nan,
                             'p10_mm': np.percentile(v, 10) if len(v) else np.nan, 'p25_mm': np.percentile(v, 25) if len(v) else np.nan,
                             'p75_mm': np.percentile(v, 75) if len(v) else np.nan, 'p90_mm': np.percentile(v, 90) if len(v) else np.nan,
                             'min_mm': v.min() if len(v) else np.nan, 'max_mm': v.max() if len(v) else np.nan}
                         for k, v in groups.items()}).T.sort_index()
    clim.index.name = 'month_day'
    md = month_day(swe.index)
    pct, pom = [], []
    for val, k in zip(swe.to_numpy(), md):
        ref = groups.get(k, np.array([]))
        if not np.isfinite(val) or len(ref) < min_years:
            pct.append(np.nan)
            pom.append(np.nan)
            continue
        pct.append(percentileofscore(ref, val, kind=kind_pct))
        med = np.median(ref)
        pom.append(100 * val / med if med > 0 else np.nan)
    res = pd.DataFrame({'snow_water_equivalent_mm': swe, 'percentile': pct, 'percent_of_median': pom}, index=swe.index)
    res.index.name = 'date'
    path = out('swe_percentiles.csv')
    cpath = out('swe_climatology.csv')
    res.round(2).to_csv(path, date_format='%Y-%m-%d')
    clim.round(2).to_csv(cpath)
    complete({'output_file': path, 'outputs': {'climatology': cpath}, 'rows': len(res), 'column_used': sc,
              'base_period': [str(base_start.date()), str(base_end.date())], 'min_years': min_years, 'percentile_kind': kind_pct,
              'days_without_enough_base_years': int(res.percentile.isna().sum() - swe.isna().sum()),
              'function': 'scipy.stats.percentileofscore'})

if MODE == 'drought':
    pd_src = table('precip') if p.get('precip') else d
    pr, pc = column(pd_src, 'precipitation', 'precip' if p.get('precip') else 'file')
    when = str(p.get('date') or '04-01')
    wy = pd.Series(water_year(swe.index), index=swe.index)
    rows = []
    for y, s in swe.groupby(wy.to_numpy()):
        start = pd.Timestamp(year=y - 1 if m0 > 1 else y, month=m0, day=1)
        if when == 'peak':
            full = s.dropna()
            cov = s.notna().mean()
            if full.empty or cov < min_cov:
                continue
            t, v = full.idxmax(), float(full.max())
        else:
            mm, dd = (int(x) for x in when.split('-'))
            t = pd.Timestamp(year=y if mm < m0 or m0 == 1 else y - 1, month=mm, day=dd)
            v = float(s.get(t, np.nan))
            if not np.isfinite(v):
                continue
        span = pr.loc[start:t]
        cov_p = span.notna().mean() if len(span) else 0
        rows.append({'water_year': int(y), 'assessment_date': t.strftime('%Y-%m-%d'), 'swe_mm': v,
                     'wytd_precipitation_mm': float(span.sum()) if cov_p >= min_cov else np.nan, 'precip_coverage': round(float(cov_p), 3)})
    if not rows:
        fail('no water year has SWE on the assessment date')
    res = pd.DataFrame(rows).set_index('water_year')
    inbase = (res.index >= water_year(pd.DatetimeIndex([base_start]))[0]) & (res.index <= water_year(pd.DatetimeIndex([base_end]))[0])
    bs, bp = res.swe_mm[inbase].dropna().to_numpy(), res.wytd_precipitation_mm[inbase].dropna().to_numpy()
    if len(bs) < min_years or len(bp) < min_years:
        fail(f'the base period holds {len(bs)} years with SWE and {len(bp)} with precipitation; at least {min_years} are needed')
    st = float(p.get('swe_threshold_percentile') or 50)
    pt = float(p.get('precip_threshold_percentile') or 50)
    res['swe_percentile'] = [percentileofscore(bs, v, kind=kind_pct) for v in res.swe_mm]
    res['precip_percentile'] = [percentileofscore(bp, v, kind=kind_pct) if np.isfinite(v) else np.nan for v in res.wytd_precipitation_mm]

    def label(r):
        if r.swe_percentile >= st:
            return 'none'
        if not np.isfinite(r.precip_percentile):
            return 'snow_drought_unclassified'
        return 'warm' if r.precip_percentile >= pt else 'dry'

    res['type'] = [label(r) for r in res.itertuples()]
    path = out('snow_drought.csv')
    res.round(2).to_csv(path)
    counts = res['type'].value_counts().to_dict()
    complete({'output_file': path, 'rows': len(res), 'columns_used': [sc, pc], 'assessment': when,
              'base_period': [str(base_start.date()), str(base_end.date())], 'base_years': int(len(bs)),
              'swe_threshold_percentile': st, 'precip_threshold_percentile': pt, 'percentile_kind': kind_pct,
              'counts': counts, 'function': 'scipy.stats.percentileofscore'})

fail(f'unknown mode {MODE}')
