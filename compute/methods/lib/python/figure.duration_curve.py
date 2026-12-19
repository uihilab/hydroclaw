# Flow-duration curve (Vogel & Fennessey 1994): daily values ranked from largest to smallest and
# plotted against exceedance probability, Weibull plotting position i/(n+1), on a log value axis.
# Zero and negative values cannot sit on a log axis: they are counted and stated in the legend and
# the result, not dropped silently. Inputs: file (CSV with a date column), column (the one numeric
# column otherwise), start, end (ISO dates), ylabel, output_name.
import json
import numpy as np, pandas as pd
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, column_label, PALETTE

p = inputs()


def table(key):
    v = p.get(key)
    if isinstance(v, list): v = v[0] if v else None
    if isinstance(v, dict): v = v.get('output_file') or v.get('file')
    if not v: fail(f"input '{key}' is missing")
    return str(v), pd.read_csv(v)


f, d = table('file')
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
if dc is None: fail(f'{f} has no date column')
col = p.get('column')
if col and col not in d.columns: fail(f"{f} has no column '{col}' ({', '.join(map(str, d.columns))})")
if not col:
    num = value_columns([c for c in d.columns if c != dc and pd.api.types.is_numeric_dtype(d[c])], d)
    if len(num) != 1: fail(f"{f} has {len(num)} numeric columns ({', '.join(map(str, num))}); give 'column'")
    col = num[0]
s = pd.Series(pd.to_numeric(d[col], errors='coerce').values, index=pd.to_datetime(d[dc], errors='coerce')).dropna()
s = s[s.index.notna()].sort_index()
if p.get('start'): s = s[s.index >= pd.Timestamp(p['start'])]
if p.get('end'): s = s[s.index <= pd.Timestamp(p['end'])]
if s.index.to_series().diff().median() < pd.Timedelta(hours=23):
    fail(f'{col} is sub-daily; a flow-duration curve is drawn from daily values (aggregate with transform.resample first)')
if len(s) < 365: fail(f'{len(s)} daily values of {col}; a duration curve needs at least a year')
v = np.sort(s.values)[::-1]; n = len(v)
pe = 100.0 * np.arange(1, n + 1) / (n + 1)
zeros = int((v <= 0).sum())
q = {f'Q{k}': float(np.interp(k, pe, v)) for k in (5, 10, 50, 90, 95)}

apply_publication_style(font_size=12, axes_linewidth=1.2)
fig, ax = plt.subplots(figsize=(5.5, 4))
lab = f'{s.index[0]:%Y-%m-%d} to {s.index[-1]:%Y-%m-%d}, n = {n} days' + (f'; {zeros} zero days not shown' if zeros else '')
ax.plot(pe[v > 0], v[v > 0], color=PALETTE['blue_main'], lw=1.4, label=lab)
ax.set_yscale('log'); ax.set_xlim(0, 100)
ax.set_xlabel('Exceedance probability (%)'); ax.set_ylabel(column_label(col, p.get('ylabel')))
ax.legend(loc='upper left', bbox_to_anchor=(0, -0.16), frameon=False, fontsize=9)
name = p.get('output_name') or f'duration_curve_{col}'
written = finalize_figure(fig, out(f'{name}.png'), bbox_inches='tight')
res = {'column': col, 'n': n, 'start': s.index[0].isoformat(), 'end': s.index[-1].isoformat(), 'zero_or_negative': zeros, **q}
sp = out(f'{name}_quantiles.json'); json.dump(res, open(sp, 'w'), indent=1)
complete({'output_file': written[0], 'figure': written[0], 'outputs': written + [sp], **res})
