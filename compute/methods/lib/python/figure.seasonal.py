# Month-by-year view of a series: a heatmap of monthly values (one column per year, one row per
# month) or, with mode 'climatology', the median and interquartile range of each calendar month
# across years. Daily or sub-daily input is aggregated to months ('how': mean, or sum for
# precipitation-like columns); a month with fewer than min_coverage (0.8) of its days is left empty.
# Inputs: file (CSV with a date column), column (the one numeric column otherwise), how, mode
# ('heatmap' or 'climatology'), min_coverage, label, cmap, output_name.
import json
import numpy as np, pandas as pd
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator
from hydro_style import apply_publication_style, finalize_figure, column_label, PALETTE

p = inputs()
MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']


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
precip = any(k in col.lower() for k in ('precip', 'prcp', 'rain', 'ppt'))
how = p.get('how') or ('sum' if precip else 'mean')
if how not in ('mean', 'sum'): fail(f"how must be 'mean' or 'sum', not '{how}'")
cov = float(p.get('min_coverage', 0.8))
step = s.index.to_series().diff().median()
if step < pd.Timedelta(days=27):
    daily = s.resample('D').sum(min_count=1) if how == 'sum' else s.resample('D').mean()
    g = daily.resample('MS')
    val = g.sum(min_count=1) if how == 'sum' else g.mean()
    val[(g.count() / val.index.days_in_month) < cov] = np.nan
else:
    val = s.resample('MS').mean()
val = val.dropna()
if val.empty: fail(f'no month of {col} meets the coverage of {cov:.0%}')
tbl = pd.DataFrame({'year': val.index.year, 'month': val.index.month, 'value': val.values})
years = np.arange(tbl.year.min(), tbl.year.max() + 1)
M = np.full((12, len(years)), np.nan)
M[tbl.month.values - 1, tbl.year.values - years[0]] = tbl.value.values
lab = column_label(col, p.get('label'))
lab = f'{lab}, monthly {"total" if how == "sum" else "mean"}'

apply_publication_style(font_size=12, axes_linewidth=1.2)
mode = p.get('mode') or 'heatmap'
if mode == 'heatmap':
    fig, ax = plt.subplots(figsize=(max(6, 0.12 * len(years) + 3), 4))
    m = ax.pcolormesh(np.arange(years[0] - 0.5, years[-1] + 1), np.arange(0.5, 13), M, shading='flat',
                      cmap=p.get('cmap') or ('YlGnBu' if precip else 'viridis'))
    ax.set_yticks(range(1, 13)); ax.set_yticklabels(MONTHS); ax.invert_yaxis()
    ax.set_xlabel('Year'); ax.set_ylabel('Month')
    ax.xaxis.set_major_locator(MaxNLocator(integer=True))
    fig.colorbar(m, ax=ax, pad=0.02).set_label(lab)
elif mode == 'climatology':
    clim = tbl.groupby('month').value.describe()
    fig, ax = plt.subplots(figsize=(6, 3.8))
    ax.fill_between(clim.index, clim['25%'], clim['75%'], color=PALETTE['blue_main'], alpha=0.25, lw=0, label='interquartile range')
    ax.plot(clim.index, clim['50%'], 'o-', color=PALETTE['blue_main'], ms=4, label=f'median, {years[0]}-{years[-1]}')
    ax.set_xticks(range(1, 13)); ax.set_xticklabels(MONTHS); ax.set_xlim(0.5, 12.5)
    ax.set_xlabel('Month'); ax.set_ylabel(lab)
    ax.legend(loc='upper left', bbox_to_anchor=(0, -0.18), frameon=False, fontsize=9, ncols=2)
else:
    fail(f"mode must be 'heatmap' or 'climatology', not '{mode}'")
name = p.get('output_name') or f'seasonal_{col}'
written = finalize_figure(fig, out(f'{name}.png'), bbox_inches='tight')
tp = out(f'{name}_monthly.csv'); tbl.to_csv(tp, index=False)
med = tbl.groupby('month').value.median()
res = {'column': col, 'how': how, 'mode': mode, 'months': int(len(tbl)), 'first_year': int(years[0]), 'last_year': int(years[-1]),
       'wettest_or_highest_month': MONTHS[int(med.idxmax()) - 1], 'median_of_that_month': float(med.max())}
complete({'output_file': written[0], 'figure': written[0], 'outputs': written + [tp], **res})
