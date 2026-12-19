# Observed against simulated (modelled, rated, estimated) values with the 1:1 line and the
# Nash-Sutcliffe efficiency (Nash & Sutcliffe 1970), the Kling-Gupta efficiency with its parts
# r, alpha = sd_sim / sd_obs, beta = mean_sim / mean_obs (Gupta et al. 2009) and percent bias,
# 100 * sum(sim - obs) / sum(obs) (Moriasi et al. 2007). Inputs: file holding both columns
# (obs_column and sim_column, or columns named observed and simulated), or file (simulated) and
# other (observed), paired by date (by row when neither has dates), with column / other_column.
# Params: log (bool), xlabel, ylabel, output_name.
import json, math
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


def date_col(d):
    return next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)


def pick(d, f, want, avoid=()):
    if want:
        if want not in d.columns: fail(f"{f} has no column '{want}' ({', '.join(map(str, d.columns))})")
        return want
    num = value_columns([c for c in d.columns if c not in avoid and c != date_col(d) and pd.api.types.is_numeric_dtype(d[c])], d)
    if len(num) != 1: fail(f"{f} has {len(num)} numeric columns ({', '.join(map(str, num))}); name the column")
    return num[0]


def indexed(d, c):
    v = pd.Series(pd.to_numeric(d[c], errors='coerce').values)
    dc = date_col(d)
    if dc is not None: v.index = pd.to_datetime(d[dc], errors='coerce')
    return v, dc is not None


f, d = table('file')
if p.get('other'):
    g, e = table('other')
    sc = pick(d, f, p.get('column') or p.get('sim_column')); oc = pick(e, g, p.get('other_column') or p.get('obs_column'))
    sim, a = indexed(d, sc); obs, b = indexed(e, oc)
    if a != b: fail('one table has dates and the other does not; both must have dates or neither')
    if a and (sim.index.duplicated().any() or obs.index.duplicated().any()): fail('a table has more than one value for some dates; pair them in one file (obs_column, sim_column)')
else:
    low = {str(c).lower(): c for c in d.columns}
    oc = p.get('obs_column') or low.get('observed') or low.get('obs')
    sc = p.get('sim_column') or low.get('simulated') or low.get('sim')
    if not oc or not sc: fail(f"{f}: give obs_column and sim_column (columns: {', '.join(map(str, d.columns))})")
    oc = pick(d, f, oc); sc = pick(d, f, sc)
    # both columns in one table: pair by row (measurements can share a date)
    obs, sim = pd.to_numeric(d[oc], errors='coerce'), pd.to_numeric(d[sc], errors='coerce')
both = pd.concat([obs.rename('obs'), sim.rename('sim')], axis=1, join='inner').dropna()
if len(both) < 3: fail(f'{len(both)} paired values of {oc} and {sc}')
o, s = both.obs.values.astype(float), both.sim.values.astype(float)
if np.var(o) == 0 or o.mean() == 0: fail('the observed values are constant or average zero; NSE and KGE are undefined')
nse = float(1 - np.sum((s - o) ** 2) / np.sum((o - o.mean()) ** 2))
r = float(np.corrcoef(o, s)[0, 1]); alpha = float(s.std() / o.std()); beta = float(s.mean() / o.mean())
kge = float(1 - math.sqrt((r - 1) ** 2 + (alpha - 1) ** 2 + (beta - 1) ** 2))
pbias = float(100 * np.sum(s - o) / np.sum(o))

apply_publication_style(font_size=12, axes_linewidth=1.2)
fig, ax = plt.subplots(figsize=(4.6, 4.6))
ax.scatter(o, s, s=10, alpha=0.6, color=PALETTE['blue_main'], lw=0)
lo, hi = float(min(o.min(), s.min())), float(max(o.max(), s.max()))
if p.get('log'):
    if lo <= 0: fail('zero or negative values cannot sit on log axes')
    lo, hi = lo / 1.15, hi * 1.15
    ax.set_xscale('log'); ax.set_yscale('log')
else:
    pad = 0.04 * (hi - lo); lo, hi = lo - pad, hi + pad
ax.plot([lo, hi], [lo, hi], color='0.3', lw=0.9, ls='--', label='1:1')
ax.set_xlim(lo, hi); ax.set_ylim(lo, hi); ax.set_aspect('equal')
ax.set_xlabel(column_label(oc, p.get('xlabel'))); ax.set_ylabel(column_label(sc, p.get('ylabel')))
ax.text(0.04, 0.96, f'n = {len(both)}\nNSE = {nse:.3f}\nKGE = {kge:.3f}\nPBIAS = {pbias:+.1f}%', transform=ax.transAxes, va='top', fontsize=9)
ax.legend(loc='lower right', frameon=False, fontsize=9)
name = p.get('output_name') or f'{sc}_vs_{oc}'
written = finalize_figure(fig, out(f'{name}.png'), bbox_inches='tight')
res = {'observed': oc, 'simulated': sc, 'n': int(len(both)), 'nse': nse, 'kge': kge, 'kge_r': r, 'kge_alpha': alpha, 'kge_beta': beta, 'pbias_pct': pbias}
sp = out(f'{name}_fit.json'); json.dump(res, open(sp, 'w'), indent=1)
complete({'output_file': written[0], 'figure': written[0], 'outputs': written + [sp], **res})
