# Standardized SWE index (Huning and AghaKouchak 2020, PNAS 117, 19753). Daily SWE is integrated to
# monthly totals (complete months only); the 3-month integral A(m) = SWE(m-2) + SWE(m-1) + SWE(m) is
# ranked within each calendar month across years; each value gets the Gringorten plotting position
# p = (i - 0.44) / (N + 0.12) and SWEI = inverse standard normal of p. Months whose 3-month
# integral is nonzero in fewer than 75 % of years are not standardized (near normal, as the paper
# excludes such grid boxes). Zeros: the paper perturbs zeros at random below the smallest nonzero
# value; here the zeros of a month share the mid-rank of the tied zero block, the expected rank under
# that perturbation, so the index is deterministic. SWEI <= -0.5 is drier than normal (D0-D4).
# Inputs: file = daily CSV with a date and SWE column (snow_water_equivalent[_mm|_in], swe, wteq).
# Params: scale_months (3), base_start / base_end (calibration years; default the whole record),
# min_coverage (0.9 of days per month), min_nonzero_fraction (0.75), drought_threshold (-0.5).
import numpy as np
import pandas as pd
from scipy.stats import norm, rankdata
from scipy.stats.mstats import plotting_positions

p = inputs()
TO_MM = {'mm': 1.0, 'cm': 10.0, 'm': 1000.0, 'in': 25.4}
d = pd.read_csv(p.get('file') or fail("input 'file' is missing"))
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None) or fail("input 'file' has no date column")
d[dc] = pd.to_datetime(d[dc].astype(str).str[:10], errors='coerce')
d = d.dropna(subset=[dc]).drop_duplicates(dc).set_index(dc).sort_index()
col, unit = p.get('snow_water_equivalent_column'), ''
if not col:
    for nme in ('snow_water_equivalent', 'swe', 'wteq'):
        exact = [c for c in d.columns if c.lower() == nme]
        cand = [c for c in d.columns if c.lower().startswith(nme + '_') and c.lower()[len(nme) + 1:] in TO_MM]
        if exact:
            col = exact[0]
            break
        if len(cand) == 1:
            col, unit = cand[0], cand[0].lower()[len(nme) + 1:]
            break
elif col not in d.columns:
    fail(f"no column '{col}'")
if not col:
    fail('no SWE column; give snow_water_equivalent_column')
swe = (pd.to_numeric(d[col], errors='coerce') * (TO_MM[unit] if unit else 1.0)).asfreq('D')
k = int(p.get('scale_months') or 3)
cov = float(p.get('min_coverage') or 0.9)
mnz = float(p.get('min_nonzero_fraction') or 0.75)
thr = float(p.get('drought_threshold') if p.get('drought_threshold') is not None else -0.5)
monthly = swe.resample('MS').sum(min_count=1).where(swe.notna().resample('MS').mean() >= cov)
agg = monthly.rolling(k, min_periods=k).sum()
base = agg
if p.get('base_start') or p.get('base_end'):
    base = agg.loc[p.get('base_start') or agg.index[0]:p.get('base_end') or agg.index[-1]]
swei = pd.Series(np.nan, index=agg.index)
check = []
eligible = {}
for m in range(1, 13):
    ref = base[base.index.month == m].dropna()
    vals = agg[agg.index.month == m].dropna()
    if len(ref) < 10:
        eligible[m] = 'fewer than 10 years'
        continue
    nz = float((ref > 0).mean())
    if nz < mnz:
        eligible[m] = f'nonzero in {nz:.0%} of years (near normal)'
        continue
    eligible[m] = 'standardized'
    n = len(ref)
    # rank among the reference years, ties (zeros included) taking the mid-rank; a year outside the
    # reference period is ranked among the reference years plus itself
    ref_rank = pd.Series(rankdata(ref.to_numpy(), method='average'), index=ref.index)
    for t, v in vals.items():
        if t in ref_rank.index:
            r, nn = ref_rank[t], n
        else:
            r, nn = rankdata(np.append(ref.to_numpy(), v), method='average')[-1], n + 1
        swei[t] = norm.ppf((r - 0.44) / (nn + 0.12))
    # cross-check: scipy's Gringorten plotting positions (alpha = beta = 0.44) on the nonzero reference values
    nzref = ref[ref > 0]
    if len(nzref) == len(set(nzref)) and len(nzref) == n:
        pp = plotting_positions(ref.to_numpy(), alpha=0.44, beta=0.44)
        mine = norm.cdf(swei[ref.index].to_numpy())
        check.append(float(np.nanmax(np.abs(np.asarray(pp) - mine))))
res = pd.DataFrame({'swe_3month_integral_mm_d': agg, 'swei': swei.round(3)})
res['drier_than_normal'] = res.swei <= thr
res['calendar_month_status'] = [eligible.get(t.month, '') for t in res.index]
res.index.name = 'date'
path = out('swei.csv')
res.to_csv(path, date_format='%Y-%m-%d')
complete({'output_file': path, 'rows': int(res.swei.notna().sum()), 'column_used': col, 'scale_months': k,
          'months_standardized': [m for m, s in eligible.items() if s == 'standardized'],
          'max_difference_vs_scipy_plotting_positions': max(check) if check else None,
          'drought_threshold': thr, 'zero_handling': 'mid-rank of tied zeros (expectation of the random perturbation)',
          'function': 'scipy.stats.rankdata, scipy.stats.norm.ppf'})
