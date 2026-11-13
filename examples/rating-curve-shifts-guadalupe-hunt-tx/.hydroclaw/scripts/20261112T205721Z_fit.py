# Stage-discharge rating Q = a (h - h0)^b fitted to field measurements by nonlinear least squares on
# ln Q (scipy.optimize.curve_fit; h0 fixed when given, else estimated below the lowest measured
# stage). Reports parameter standard errors and the residual standard deviation s of ln Q (95% band
# exp(+-1.96 s)); writes the model (JSON, read by rating.curve.apply), the measurements with rated
# discharge, and a plot. Input: file (date, stage and discharge columns, found by name or given as
# stage_col / discharge_col). Params: segments (1), h0, start, end.
import json, numpy as np, pandas as pd
from scipy.optimize import curve_fit
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
p = inputs()
if not p.get('file'): fail("input 'file' (field measurements) is missing")
if int(p.get('segments') or 1) != 1: fail('only a single-control rating (segments = 1) is implemented; fit each control by its stage range')
d = pd.read_csv(p['file'])
def pick(want, pat):
    if want:
        if want not in d.columns: fail(f"no column '{want}' (columns: {', '.join(d.columns)})")
        return want
    hit = [c for c in d.columns if any(k in c.lower() for k in pat) and pd.api.types.is_numeric_dtype(d[c])]
    hit = [c for c in hit if c.endswith(('_ft', '_cfs'))] or hit
    if not hit: fail(f"no column named like {pat} (columns: {', '.join(d.columns)})")
    return hit[0]
hc = pick(p.get('stage_col'), ('stage', 'gage_height', 'gh_'))
qc = pick(p.get('discharge_col'), ('discharge', 'flow', 'q_cfs', 'q_cms'))
dc = next((c for c in d.columns if c.lower() in ('date', 'datetime', 'time')), None)
if dc:
    d[dc] = pd.to_datetime(d[dc], errors='coerce', utc=True).dt.tz_localize(None)
    if p.get('start'): d = d[d[dc] >= pd.Timestamp(p['start'])]
    if p.get('end'): d = d[d[dc] <= pd.Timestamp(p['end'])]
d = d[(pd.to_numeric(d[qc], errors='coerce') > 0) & pd.to_numeric(d[hc], errors='coerce').notna()].copy()
if len(d) < 10: fail(f'only {len(d)} measurements with positive discharge and a stage')
h = d[hc].to_numpy(float); lq = np.log(d[qc].to_numpy(float)); hmin, hmax = h.min(), h.max()
if p.get('h0') is not None:
    h0 = float(p['h0'])
    if h0 >= hmin: fail(f'h0 {h0} is not below the lowest measured stage {hmin}')
    par, cov = curve_fit(lambda x, lna, b: lna + b * np.log(x - h0), h, lq, p0=(lq.mean(), 2.0))
    lna, b = par; se = list(np.sqrt(np.diag(cov))) + [0.0]
else:
    span = max(hmax - hmin, 1.0); hi = hmin - 1e-3 * span; lo = hmin - 10 * span
    g = hmin - 0.2 * span; b0, l0 = np.polyfit(np.log(h - g), lq, 1)
    par, cov = curve_fit(lambda x, lna, b, h0: lna + b * np.log(np.clip(x - h0, 1e-9, None)), h, lq,
                         p0=(l0, min(max(b0, 0.6), 9.0), g), bounds=([-np.inf, 0.5, lo], [np.inf, 10.0, hi]), maxfev=20000)
    lna, b, h0 = par; se = list(np.sqrt(np.diag(cov)))
    if abs(h0 - lo) < 1e-6 * span or abs(h0 - hi) < 1e-6 * span: fail(f'the zero-flow stage h0 hit its bound ({h0:.3f}); give h0 or check the measurements')
rated = np.exp(lna) * (h - h0) ** b
k = 2 if p.get('h0') is not None else 3
s = float(np.sqrt(np.sum((lq - np.log(rated)) ** 2) / (len(h) - k)))
model = {'form': 'Q = a (h - h0)^b', 'a': float(np.exp(lna)), 'b': float(b), 'h0': float(h0), 'se_ln_a': float(se[0]), 'se_b': float(se[1]),
         'se_h0': float(se[2]), 'h0_fixed': p.get('h0') is not None, 'sigma_ln_q': s, 'band_95_factor': float(np.exp(1.96 * s)),
         'n': int(len(d)), 'stage_min': float(hmin), 'stage_max': float(hmax), 'stage_column': hc, 'discharge_column': qc,
         'r2_ln': float(1 - np.sum((lq - np.log(rated)) ** 2) / np.sum((lq - lq.mean()) ** 2))}
if dc: model.update(first=str(d[dc].min().date()), last=str(d[dc].max().date()))
mp = out('rating_model.json'); json.dump(model, open(mp, 'w'), indent=1)
d['rated'] = rated; d['residual_pct'] = 100 * (d[qc] - rated) / rated
tp = out('rating_fit.csv'); d[[c for c in (dc, hc, qc) if c] + ['rated', 'residual_pct']].to_csv(tp, index=False)
fig, ax = plt.subplots(figsize=(5, 4), dpi=200)
ax.scatter(d[qc], h, s=6, c='0.35', label=f'Measurements (n = {len(d)})')
hh = np.linspace(max(hmin, h0 + 1e-6), hmax, 200); qq = np.exp(lna) * (hh - h0) ** b
ax.plot(qq, hh, 'C0', label='Rating')
ax.fill_betweenx(hh, qq / model['band_95_factor'], qq * model['band_95_factor'], color='C0', alpha=0.15, lw=0, label='95% band')
ax.set_xscale('log'); ax.set_xlabel(qc); ax.set_ylabel(hc); ax.legend(frameon=False, fontsize=8); fig.tight_layout()
fp = out('rating_curve.png'); fig.savefig(fp); plt.close(fig)
complete({'output_file': mp, 'outputs': [mp, tp, fp], **{k: v for k, v in model.items() if isinstance(v, (int, float, str, bool))}})
