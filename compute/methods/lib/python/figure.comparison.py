# Scatter of two estimates of the same quantity, paired by date (or by row when neither table has
# dates), with the 1:1 line and the bias (file minus other), RMSE, Pearson r and n annotated.
# Inputs: file (y axis) and other (x axis, the reference); the column of each is the one numeric
# column (or the one named for the file), or file_column / other_column. Params: xlabel, ylabel,
# title, output_name.
import json, numpy as np, pandas as pd
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
p = inputs()
def load(key):
    if not p.get(key): fail(f"input '{key}' is missing")
    d = pd.read_csv(p[key]); dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time')), None)
    col = p.get(f'{key}_column')
    if not col:
        num = value_columns([c for c in d.columns if c != dc and pd.api.types.is_numeric_dtype(d[c])], d)
        if len(num) > 1:
            stem = str(p[key]).replace('\\', '/').rsplit('/', 1)[-1].rsplit('.', 1)[0]
            named = [c for c in num if c == stem or c.startswith(stem + '_')]
            if len(named) != 1: fail(f"input '{key}' has {len(num)} numeric columns ({', '.join(num)}); give {key}_column")
            num = named
        if not num: fail(f"input '{key}' has no numeric column")
        col = num[0]
    if col not in d.columns: fail(f"input '{key}' has no column '{col}'")
    s = pd.to_numeric(d[col], errors='coerce')
    if dc is not None: s.index = pd.to_datetime(d[dc], errors='coerce')
    return s, col, dc is not None
y, ycol, yd = load('file'); x, xcol, xd = load('other')
if yd != xd: fail('one table has dates and the other does not; both must have dates or neither')
both = pd.concat([x.rename('x'), y.rename('y')], axis=1, join='inner').dropna()
if len(both) < 3: fail(f'the two inputs share {len(both)} paired values')
bias = float((both.y - both.x).mean()); rmse = float(np.sqrt(((both.y - both.x) ** 2).mean())); r = float(np.corrcoef(both.x, both.y)[0, 1])
fig, ax = plt.subplots(figsize=(4.2, 4.2), dpi=200)
ax.scatter(both.x, both.y, s=4, alpha=0.4, color='C0', lw=0)
lo, hi = float(min(both.x.min(), both.y.min())), float(max(both.x.max(), both.y.max())); pad = 0.03 * (hi - lo)
ax.plot([lo - pad, hi + pad], [lo - pad, hi + pad], color='0.3', lw=0.8, ls='--', label='1:1')
ax.set_xlim(lo - pad, hi + pad); ax.set_ylim(lo - pad, hi + pad); ax.set_aspect('equal')
ax.set_xlabel(p.get('xlabel') or xcol); ax.set_ylabel(p.get('ylabel') or ycol)
if p.get('title'): ax.set_title(p['title'], fontsize=10)
ax.text(0.03, 0.97, f'n = {len(both)}\nbias = {bias:.3g}\nRMSE = {rmse:.3g}\nr = {r:.3f}', transform=ax.transAxes, va='top', fontsize=8)
ax.legend(loc='lower right', frameon=False, fontsize=8); fig.tight_layout()
name = p.get('output_name') or f'{ycol}_vs_{xcol}'
fp = out(f'{name}.png'); fig.savefig(fp); plt.close(fig)
stats = {'n': len(both), 'bias': bias, 'rmse': rmse, 'r': r, 'x': xcol, 'y': ycol}
sp = out(f'{name}_stats.json'); json.dump(stats, open(sp, 'w'), indent=1)
complete({'output_file': fp, 'outputs': [fp, sp], **stats})
