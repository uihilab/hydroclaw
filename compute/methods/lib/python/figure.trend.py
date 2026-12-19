# Annual values with the Sen (1968) slope line and the Mann-Kendall test (Mann 1945; Kendall 1975):
# S statistic, variance corrected for ties, normal approximation with continuity correction, two-sided
# p-value. The line is the Theil-Sen fit (scipy.stats.theilslopes, Conover intercept).
# Inputs: file (CSV with a year column, water_year or year, or a date column; one value per year),
# column (the value column; the one numeric column otherwise), ylabel, output_name.
import json, math
import numpy as np, pandas as pd
from scipy import stats
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator
from hydro_style import apply_publication_style, finalize_figure, column_label, PALETTE

p = inputs()


def table(key):
    v = p.get(key)
    if isinstance(v, list): v = v[0] if v else None
    if isinstance(v, dict): v = v.get('output_file') or v.get('file')
    if not v: fail(f"input '{key}' is missing")
    return str(v), pd.read_csv(v)


f, d = table('file')
yc = next((c for c in d.columns if str(c).lower() in ('water_year', 'year', 'wy', 'climate_year')), None)
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None)
if yc is None and dc is None: fail(f'{f} has no year or date column')
years = pd.to_numeric(d[yc], errors='coerce') if yc else pd.to_datetime(d[dc], errors='coerce').dt.year
col = p.get('column')
if col and col not in d.columns: fail(f"{f} has no column '{col}' ({', '.join(map(str, d.columns))})")
if not col:
    num = value_columns([c for c in d.columns if c not in (yc, dc) and pd.api.types.is_numeric_dtype(d[c])], d)
    if len(num) != 1: fail(f"{f} has {len(num)} numeric columns ({', '.join(map(str, num))}); give 'column'")
    col = num[0]
s = pd.Series(pd.to_numeric(d[col], errors='coerce').values, index=years.values).dropna()
s = s[pd.notna(s.index)]
if s.index.duplicated().any(): fail(f'{f} has more than one value for some years ({sorted(set(s.index[s.index.duplicated()]))[:5]}); give one value per year')
s = s.sort_index()
if len(s) < 10: fail(f'{len(s)} annual values of {col}; the Mann-Kendall normal approximation needs at least 10')
x = s.index.values.astype(float); y = s.values.astype(float); n = len(y)

S = float(sum(np.sign(y[i + 1:] - y[i]).sum() for i in range(n - 1)))
_, ties = np.unique(y, return_counts=True)
var = (n * (n - 1) * (2 * n + 5) - sum(t * (t - 1) * (2 * t + 5) for t in ties if t > 1)) / 18.0
z = (S - np.sign(S)) / math.sqrt(var) if var > 0 else 0.0
pval = float(2 * stats.norm.sf(abs(z)))
tau = S / (n * (n - 1) / 2)
slope, intercept, lo, hi = stats.theilslopes(y, x, alpha=0.95)

ylab = column_label(col, p.get('ylabel'))
unit = ylab[ylab.rfind('(') + 1:-1] if ylab.endswith(')') else 'units'
apply_publication_style(font_size=12, axes_linewidth=1.2)
fig, ax = plt.subplots(figsize=(7, 3.8))
ax.plot(x, y, 'o-', ms=4, lw=0.8, color=PALETTE['blue_main'], label='annual value')
ax.plot(x, intercept + slope * x, color=PALETTE['red_strong'], lw=1.6,
        label=f'Sen slope {slope * 10:+.3g} {unit} per decade (Mann-Kendall p = {pval:.3f})')
ax.set_xlabel('Water year' if str(yc).lower() == 'water_year' else 'Year'); ax.set_ylabel(ylab)
ax.xaxis.set_major_locator(MaxNLocator(integer=True))
ax.legend(loc='upper left', bbox_to_anchor=(0, -0.18), frameon=False, fontsize=9)
name = p.get('output_name') or f'trend_{col}'
written = finalize_figure(fig, out(f'{name}.png'), bbox_inches='tight')
res = {'column': col, 'n': n, 'first_year': int(x[0]), 'last_year': int(x[-1]), 'sen_slope_per_year': float(slope),
       'sen_slope_per_decade': float(slope * 10), 'slope_95ci_per_year': [float(lo), float(hi)], 'intercept': float(intercept),
       'mk_S': S, 'mk_z': float(z), 'mk_p': pval, 'kendall_tau': float(tau)}
sp = out(f'{name}_trend.json'); json.dump(res, open(sp, 'w'), indent=1)
complete({'output_file': written[0], 'figure': written[0], 'outputs': written + [sp], **res})
