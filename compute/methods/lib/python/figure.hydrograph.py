# Hydrograph: discharge or stage against time (sub-daily or daily), gaps longer than three time
# steps left as breaks, with optional threshold lines (NWS flood categories, a design flow) in the
# series' units. Inputs: file (CSV with a date column), column (the value column; the one numeric
# column otherwise), thresholds ({label: value}, or a CSV with a name column and one numeric column,
# e.g. flood categories; values in the series' units), start, end (ISO dates), log (bool), ylabel,
# output_name.
import json
import numpy as np, pandas as pd
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from hydro_style import apply_publication_style, finalize_figure, column_label, PALETTE, SEVERITY

p = inputs()
CATEGORY = {'action': SEVERITY['watch'], 'minor': SEVERITY['moderate'], 'moderate': SEVERITY['warning'], 'major': SEVERITY['emergency']}


def table(key):
    v = p.get(key)
    if isinstance(v, list): v = v[0] if v else None
    if isinstance(v, dict): v = v.get('output_file') or v.get('file')
    if not v: fail(f"input '{key}' is missing")
    return str(v), pd.read_csv(v)


f, d = table('file')
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp', 'datetime_utc')), None)
if dc is None: fail(f'{f} has no date column')
col = p.get('column')
if col and col not in d.columns: fail(f"{f} has no column '{col}' ({', '.join(map(str, d.columns))})")
if not col:
    num = value_columns([c for c in d.columns if c != dc and pd.api.types.is_numeric_dtype(d[c])], d)
    if len(num) != 1: fail(f"{f} has {len(num)} numeric columns ({', '.join(map(str, num))}); give 'column'")
    col = num[0]
idx = pd.to_datetime(d[dc], errors='coerce')
s = pd.Series(pd.to_numeric(d[col], errors='coerce').values, index=idx).dropna()
s = s[s.index.notna()].sort_index()
if p.get('start'): s = s[s.index >= pd.Timestamp(p['start'])]
if p.get('end'): s = s[s.index <= pd.Timestamp(p['end'])]
if len(s) < 2: fail(f'{len(s)} values of {col} in the period asked')
step = s.index.to_series().diff().median()
gap = (s.index.to_series().diff() > 3 * step).values
breaks = pd.Series(np.nan, index=s.index[gap] - step)
line = pd.concat([s, breaks]).sort_index()

thr = []
t = p.get('thresholds')
if isinstance(t, dict):
    thr = [(str(k), float(v)) for k, v in t.items() if v is not None]
elif t:
    tf, td = (str(t), pd.read_csv(str(t)))
    names = [c for c in td.columns if not pd.api.types.is_numeric_dtype(td[c])]
    vals = [c for c in td.columns if pd.api.types.is_numeric_dtype(td[c])]
    vc = p.get('threshold_column') or (vals[0] if len(vals) == 1 else None)
    if not names or vc is None: fail(f"{tf} needs a name column and one numeric column (or give 'threshold_column')")
    thr = [(str(r[names[0]]), float(r[vc])) for _, r in td.iterrows() if pd.notna(r[vc])]

apply_publication_style(font_size=12, axes_linewidth=1.2)
fig, ax = plt.subplots(figsize=(8, 3.6))
ax.plot(line.index, line.values, color=PALETTE['blue_main'], lw=0.8, label='observed')
for i, (nm, v) in enumerate(sorted(thr, key=lambda x: x[1])):
    ax.axhline(v, ls='--', lw=1.1, color=CATEGORY.get(nm.lower().split()[0], f'C{i + 1}'), label=f'{nm} ({v:g})')
if p.get('log'):
    if (s <= 0).any(): fail(f'{int((s <= 0).sum())} values of {col} are zero or negative; a log axis cannot show them')
    ax.set_yscale('log')
ax.set_ylabel(column_label(col, p.get('ylabel')))
ax.margins(x=0)
ax.legend(loc='upper left', bbox_to_anchor=(1.01, 1), frameon=False, fontsize=9)
name = p.get('output_name') or f'hydrograph_{col}'
written = finalize_figure(fig, out(f'{name}.png'), bbox_inches='tight')
res = {'column': col, 'n': int(len(s)), 'start': s.index[0].isoformat(), 'end': s.index[-1].isoformat(), 'time_step': str(step),
       'gaps': int(gap.sum()), 'peak': float(s.max()), 'peak_time': s.idxmax().isoformat(),
       'above_threshold': {nm: int((s > v).sum()) for nm, v in thr}}
complete({'output_file': written[0], 'figure': written[0], 'outputs': written, **res})
