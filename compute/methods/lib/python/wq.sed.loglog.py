# Suspended-sediment rating: OLS of ln SSC on ln Q of the sample day (statsmodels; with by_season,
# plus sin and cos of 2 pi decimal year), daily SSC predicted from daily discharge and multiplied by
# Duan's (1983) smearing factor (mean of the exponentiated residuals); daily load is SSC x Q
# (0.0027 short tons/day per mg/L x cfs, or 0.0864 t/day per mg/L x m3/s).
# Inputs: file (samples: date + value; rows of USGS parameter 80154 or characteristic 'Suspended
# Sediment Concentration' when those columns exist), flow (daily: date + discharge); param by_season.
import numpy as np, pandas as pd
import statsmodels.formula.api as smf
p = inputs()
for k in ('file', 'flow'):
    if not p.get(k): fail(f"input '{k}' is missing")
s = pd.read_csv(p['file'], dtype={'usgs_pcode': str})
q = pd.read_csv(p['flow'])
dcol = lambda d: next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None)
sd, qd = dcol(s), dcol(q)
if sd is None or qd is None: fail('both inputs need a date column')
pc = s['usgs_pcode'].astype(str).str.replace(r'\.0$', '', regex=True).str.zfill(5) if 'usgs_pcode' in s.columns else None
if pc is not None and pc.eq('80154').any():
    s = s[pc.eq('80154')]
elif 'characteristic' in s.columns and s.characteristic.astype(str).str.contains('Suspended Sediment Concentration', case=False).any():
    s = s[s.characteristic.astype(str).str.contains('Suspended Sediment Concentration', case=False)]
vc = p.get('file_column') or ('value' if 'value' in s.columns else None)
if not vc: fail("input 'file' has no 'value' column; give file_column")
qc = p.get('flow_column') or next((c for c in q.columns if c != qd and pd.api.types.is_numeric_dtype(q[c]) and any(k in c.lower() for k in ('flow', 'discharge', '_cfs', '_cms'))), None)
if not qc: fail("input 'flow' has no discharge column; give flow_column")
metric = qc.lower().endswith(('_cms', '_m3s'))
ss = pd.DataFrame({'day': pd.to_datetime(s[sd].astype(str).str[:10], errors='coerce'), 'c': pd.to_numeric(s[vc], errors='coerce')})
n_raw = len(ss); ss = ss[(ss.c > 0) & ss.day.notna()].groupby('day', as_index=False).c.mean()
qq = pd.DataFrame({'day': pd.to_datetime(q[qd].astype(str).str[:10], errors='coerce'), 'q': pd.to_numeric(q[qc], errors='coerce')}).dropna()
fit_df = ss.merge(qq, on='day'); fit_df = fit_df[fit_df.q > 0]
if len(fit_df) < 20: fail(f'only {len(fit_df)} sample days with positive SSC and discharge; the rating needs at least 20')
dec = lambda dd: dd.dt.year + (dd.dt.dayofyear - 0.5) / 365.25
fit_df = fit_df.assign(lc=np.log(fit_df.c), lq=np.log(fit_df.q), t=dec(fit_df.day))
season = bool(p.get('by_season'))
m = smf.ols('lc ~ lq' + (' + np.sin(2 * np.pi * t) + np.cos(2 * np.pi * t)' if season else ''), data=fit_df).fit()
bcf = float(np.mean(np.exp(m.resid)))
daily = qq[qq.q > 0].assign(lq=lambda x: np.log(x.q), t=lambda x: dec(x.day))
daily['ssc_mgl'] = np.exp(m.predict(daily)) * bcf
k, lname = (0.0864, 'load_tonnes_day') if metric else (0.0027, 'load_tons_day')
daily[lname] = daily.ssc_mgl * daily.q * k
outp = daily.rename(columns={'q': qc})[['day', qc, 'ssc_mgl', lname]].rename(columns={'day': 'date'})
outp['date'] = outp.date.dt.strftime('%Y-%m-%d')
path = out('sediment_daily.csv'); outp.to_csv(path, index=False)
fp = out('sediment_rating_samples.csv'); fit_df.assign(fitted_mgl=np.exp(m.fittedvalues) * bcf).drop(columns=['lc', 'lq', 't']).to_csv(fp, index=False)
complete({'output_file': path, 'outputs': [path, fp], 'samples_used': len(fit_df), 'samples_read': n_raw,
          'first_sample': str(fit_df.day.min().date()), 'last_sample': str(fit_df.day.max().date()),
          'intercept': float(m.params['Intercept']), 'slope': float(m.params['lq']), 'slope_se': float(m.bse['lq']),
          'r2': float(m.rsquared), 'residual_sd': float(np.sqrt(m.mse_resid)), 'smearing_factor': bcf, 'by_season': season,
          'days': len(outp), 'mean_load': float(outp[lname].mean()), 'load_unit': lname})
