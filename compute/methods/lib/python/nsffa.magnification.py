# Flood magnification and recurrence reduction under a log-linear trend in annual peaks (Vogel,
# Yaindl and Walter 2011): ln Q = a + b t + e with e ~ N(0, s^2) (two-parameter lognormal, constant
# variance), fitted by OLS (statsmodels). Over decade_step years the T-year flood grows by
# M = exp(b * decade_step) for every T; the flood that is the T-year flood today recurs every
# T_future = 1 / (1 - Phi(z_T - b*decade_step/s)) years then (recurrence reduction R = T / T_future),
# and the flood that will be the T-year flood then recurs every 1 / (1 - Phi(z_T + b*decade_step/s)) years today.
# Risk: chance of at least one exceedance of the stationary (whole-record LN2) T-year flood over
# design_life years after reference_year, under the trend and without it.
# Input: file (date + peak); params value_col, return_periods, decade_step, design_life, reference_year.
import numpy as np, pandas as pd
import statsmodels.api as sm
from scipy.stats import norm
p = inputs()
if not p.get('file'): fail("input 'file' (annual peaks) is missing")
d = pd.read_csv(p['file'])
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None)
if dc is None: fail("input 'file' has no date column")
vc = p.get('value_col') or p.get('file_column')
if not vc:
    num = value_columns([c for c in d.columns if c != dc and pd.api.types.is_numeric_dtype(d[c])], d)
    if len(num) != 1: fail(f"input 'file' has {len(num)} numeric columns ({', '.join(num)}); give value_col")
    vc = num[0]
dt = pd.to_datetime(d[dc], errors='coerce'); q = pd.to_numeric(d[vc], errors='coerce')
f = pd.DataFrame({'wy': dt.dt.year + (dt.dt.month >= 10), 'q': q}).dropna()
f = f[f.q > 0].groupby('wy', as_index=False).q.max()
if len(f) < 20: fail(f'only {len(f)} positive annual peaks; the trend needs at least 20')
t = f.wy.to_numpy(float); y = np.log(f.q.to_numpy(float))
res = sm.OLS(y, sm.add_constant(t)).fit()
a, b = res.params; s = float(np.sqrt(res.mse_resid))
dstep = float(p.get('decade_step') or 10); life = int(p.get('design_life') or 50)
ref = int(p.get('reference_year') or t.max())
Ts = np.atleast_1d(np.asarray(p.get('return_periods') or [10, 100], float))
mu_s, sd_s = y.mean(), y.std(ddof=1)
rows = []
for T in Ts:
    z = norm.ppf(1 - 1 / T)
    t_future = 1 / norm.sf(z - b * dstep / s)
    q_stat = float(np.exp(mu_s + sd_s * z))
    years = ref + 1 + np.arange(life)
    pex = norm.sf((np.log(q_stat) - (a + b * years)) / s)
    rows.append({'return_period': T, 'magnification_factor': float(np.exp(b * dstep)),
                 'return_period_after_step_of_todays_flood': float(t_future), 'recurrence_reduction_factor': float(T / t_future),
                 'return_period_today_of_future_flood': float(1 / norm.sf(z + b * dstep / s)),
                 f'flood_today_{vc}': float(np.exp(a + b * ref + s * z)), f'flood_after_step_{vc}': float(np.exp(a + b * (ref + dstep) + s * z)),
                 f'stationary_flood_{vc}': q_stat, 'design_life_risk_trend': float(1 - np.prod(1 - pex)),
                 'design_life_risk_stationary': float(1 - (1 - 1 / T) ** life)})
tab = pd.DataFrame(rows); path = out('flood_magnification.csv'); tab.to_csv(path, index=False)
complete({'output_file': path, 'n': len(f), 'trend_ln_per_year': float(b), 'trend_se': float(res.bse[1]), 'trend_p_value': float(res.pvalues[1]),
          'residual_sd_ln': s, 'decade_step': dstep, 'reference_year': ref, 'design_life': life,
          'magnification_factor': float(np.exp(b * dstep)),
          **{f'recurrence_reduction_{int(T)}': r['recurrence_reduction_factor'] for T, r in zip(Ts, rows)},
          **{f'risk_trend_{int(T)}': r['design_life_risk_trend'] for T, r in zip(Ts, rows)}})
