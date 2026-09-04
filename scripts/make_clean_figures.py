"""
make_clean_figures.py
=====================
Single source of truth for ALL publication figures.

Rules enforced:
  - No figure or axis titles anywhere
  - Consistent font (DejaVu Sans), size (8pt tick, 9pt label, 10pt legend)
  - Consistent figure widths: 1-col = 6.5in, 2-col = 9in, synthesis = 12x9
  - AORC = steelblue  |  NLDAS = #d95f02  (throughout)
  - 300 DPI output
  - No "collapsing" / anomaly highlights in LOYO plot
  - Variable labels always human-readable

Usage:
    python scripts/make_clean_figures.py
"""

import os, sys
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
import warnings
warnings.filterwarnings('ignore')

# ── Paths ─────────────────────────────────────────────────────────────────────
ROOT    = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TBL_DIR = os.path.join(ROOT, 'paper', 'tables')
FIG_DIR = os.path.join(ROOT, 'paper', 'figures')
os.makedirs(FIG_DIR, exist_ok=True)

DPI = 300

# ── Global style ─────────────────────────────────────────────────────────────
RC = {
    'font.family':          'DejaVu Sans',
    'font.size':            9,
    'axes.titlesize':       0,
    'axes.titlepad':        0,
    'figure.titlesize':     0,
    'axes.labelsize':       9,
    'xtick.labelsize':      8,
    'ytick.labelsize':      8,
    'legend.fontsize':      8.5,
    'legend.framealpha':    0.85,
    'legend.edgecolor':     '#cccccc',
    'axes.spines.top':      False,
    'axes.spines.right':    False,
    'axes.grid':            True,
    'grid.alpha':           0.35,
    'grid.linewidth':       0.6,
    'grid.linestyle':       '--',
    'grid.color':           '#999999',
    'axes.axisbelow':       True,
    'figure.dpi':           DPI,
    'savefig.dpi':          DPI,
    'savefig.bbox':         'tight',
    'lines.linewidth':      1.6,
    'lines.markersize':     5,
}
plt.rcParams.update(RC)

# ── Colors ────────────────────────────────────────────────────────────────────
CA = '#2166ac'      # AORC  – blue
CN = '#d6604d'      # NLDAS – orange-red

# ── Variable labels ──────────────────────────────────────────────────────────
VAR_LABELS = {
    'precip':             'Precipitation',
    'temp':               'Temperature',
    'shortwave':          'Shortwave',
    'longwave':           'Longwave',
    'specific_humidity':  'Sp. Humidity',
    'wind_2m':            '2-m Wind',
    'pressure':           'Pressure',
    'surface_pressure':   'Pressure',
    'et0':                'ET\u2080',
}

VAR_ORDER = ['precip','temp','shortwave','longwave','specific_humidity','wind_2m','pressure']

# ── Helpers ──────────────────────────────────────────────────────────────────
def _tbl(name):
    return pd.read_csv(os.path.join(TBL_DIR, name))

def _save(name):
    path = os.path.join(FIG_DIR, name)
    plt.savefig(path, dpi=DPI, bbox_inches='tight')
    plt.close('all')
    print(f'  saved  {name}')

def _vlab(v):
    return VAR_LABELS.get(v, v.replace('_', ' ').title())


# ══════════════════════════════════════════════════════════════════════════════
# Fig 1  ─  Climatological means  (grouped bar, one panel per unit family)
# ══════════════════════════════════════════════════════════════════════════════
def fig_climatology():
    clim = _tbl('climatology_stats.csv')
    bm   = _tbl('bias_metrics.csv')
    ann  = bm[bm['season'] == 'All'].set_index('variable')

    # Group variables by unit family so y-axes are comparable
    groups = [
        (['precip'],                           'mm day\u207b\u00b9'),
        (['temp'],                              'K'),
        (['shortwave', 'longwave'],             'W m\u207b\u00b2'),
        (['specific_humidity'],                 'kg kg\u207b\u00b9'),
        (['wind_2m'],                           'm s\u207b\u00b9'),
        (['pressure'],                          'Pa'),
    ]
    groups = [(vl, u) for vl, u in groups
              if any(v in clim['variable'].values for v in vl)]

    n = len(groups)
    fig, axes = plt.subplots(1, n, figsize=(min(2.2 * n, 13), 4),
                             sharey=False)
    if n == 1:
        axes = [axes]

    for ax, (vars_, unit) in zip(axes, groups):
        vars_ = [v for v in vars_ if v in clim['variable'].values]
        x = np.arange(len(vars_))
        w = 0.32
        aorc = clim[clim['dataset'] == 'AORC'].set_index('variable')
        nld  = clim[clim['dataset'] == 'NLDAS'].set_index('variable')
        ma = [aorc.loc[v, 'mean'] if v in aorc.index else np.nan for v in vars_]
        mn = [nld.loc[v,  'mean'] if v in nld.index  else np.nan for v in vars_]
        ax.bar(x - w/2, ma, w, color=CA, alpha=0.85, label='AORC')
        ax.bar(x + w/2, mn, w, color=CN, alpha=0.85, label='NLDAS')
        ax.set_xticks(x)
        ax.set_xticklabels([_vlab(v) for v in vars_], rotation=15, ha='right')
        ax.set_ylabel(unit)
        ax.grid(axis='y')
        if ax == axes[0]:
            ax.legend(loc='upper right')

    plt.tight_layout(w_pad=1.5)
    _save('phase1_monthly_climatology.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 2a  ─  Taylor diagram  (z-normalised, NLDAS vs AORC)
# ══════════════════════════════════════════════════════════════════════════════
def fig_taylor():
    bm   = _tbl('bias_metrics.csv')[lambda d: d['season'] == 'All']
    clim = _tbl('climatology_stats.csv')

    fig = plt.figure(figsize=(5.8, 5.5))
    ax  = fig.add_subplot(111, projection='polar')

    std_ref = 1.0
    std_max = 1.65

    # RMSE dashed arcs centred on (r=1, σ=0)
    for rv in [0.25, 0.5, 0.75, 1.0, 1.25]:
        th = np.linspace(0, np.pi / 2, 300)
        xc = std_ref + rv * np.cos(th + np.pi)
        yc =           rv * np.sin(th + np.pi)
        ra = np.sqrt(xc**2 + yc**2)
        ta = np.arctan2(yc, xc)
        m  = (ta >= 0) & (ta <= np.pi / 2) & (ra <= std_max)
        if m.any():
            ax.plot(ta[m], ra[m], '--', color='grey', lw=0.5, alpha=0.5)

    # Correlation grid lines already drawn by polar axes

    # Reference star (AORC)
    ax.plot(0, std_ref, 'k*', markersize=12, zorder=5, label='AORC (ref.)')

    colors = ['#1b7837','#762a83','#d6604d','#4393c3','#f6e8c3','#a50026','#4d4d4d']
    legend_handles = []
    for i, var in enumerate(VAR_ORDER):
        row_bm = bm[bm['variable'] == var]
        if row_bm.empty:
            continue
        r_val = float(row_bm['r'].values[0])

        sa = clim[(clim['variable'] == var) & (clim['dataset'] == 'AORC')]['std'].values
        sn = clim[(clim['variable'] == var) & (clim['dataset'] == 'NLDAS')]['std'].values
        if not len(sa) or not len(sn):
            continue
        sn_norm = float(sn[0]) / float(sa[0])
        theta_  = np.arccos(np.clip(r_val, -1, 1))

        c = colors[i % len(colors)]
        h, = ax.plot(theta_, sn_norm, 'o', color=c, markersize=9, zorder=4,
                     label=f'{_vlab(var)}  (r = {r_val:.2f})')
        legend_handles.append(h)

    ax.set_thetamax(90)
    ax.set_rlim(0, std_max)
    ax.set_thetagrids([0, 15, 30, 45, 60, 75, 90],
                      ['1.0', '0.97', '0.87', '0.71', '0.50', '0.26', '0.0'])
    ax.set_xlabel('Correlation coefficient', labelpad=18, fontsize=9)

    ax.legend(handles=legend_handles, loc='center left',
              bbox_to_anchor=(1.15, 0.5), fontsize=8.5,
              title='Variable', title_fontsize=9)

    plt.tight_layout()
    _save('phase2_taylor.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 2b  ─  Bias heatmap  (PBIAS % by variable × season)
# ══════════════════════════════════════════════════════════════════════════════
def fig_bias_heatmap():
    df  = _tbl('bias_metrics.csv')
    seasons = ['DJF', 'MAM', 'JJA', 'SON']
    vars_   = [v for v in VAR_ORDER if v in df['variable'].values]
    pivot   = (df[df['season'].isin(seasons)]
               .pivot(index='variable', columns='season', values='pbias')
               .reindex(index=vars_, columns=seasons))

    fig, ax = plt.subplots(figsize=(6.5, 4.2))
    im = ax.imshow(pivot.values, cmap='RdBu', vmin=-55, vmax=55, aspect='auto')
    cb = plt.colorbar(im, ax=ax, label='PBIAS (%)', fraction=0.04, pad=0.02)
    cb.ax.tick_params(labelsize=8)
    ax.set_xticks(range(len(seasons)))
    ax.set_xticklabels(seasons, fontsize=9)
    ax.set_yticks(range(len(vars_)))
    ax.set_yticklabels([_vlab(v) for v in vars_], fontsize=9)
    ax.set_xlabel('Season')
    ax.set_ylabel('Variable')

    for i in range(len(vars_)):
        for j in range(len(seasons)):
            v = pivot.values[i, j]
            if np.isfinite(v):
                tc = 'white' if abs(v) > 35 else 'black'
                ax.text(j, i, f'{v:.1f}', ha='center', va='center',
                        fontsize=7.5, color=tc, fontweight='bold')
    ax.grid(False)
    plt.tight_layout()
    _save('phase2_bias_heatmap.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 3  ─  ET₀ attribution bar
# ══════════════════════════════════════════════════════════════════════════════
def fig_et0_sensitivity():
    df  = _tbl('et0_sensitivity.csv').sort_values('mean_contribution_mm_d')
    met = _tbl('et0_metrics.csv').iloc[0]

    fig, ax = plt.subplots(figsize=(6.5, 3.8))
    colors  = [CA if v > 0 else CN for v in df['mean_contribution_mm_d']]
    ylabels = df['variable'].map(VAR_LABELS).fillna(df['variable'])

    ax.barh(ylabels, df['mean_contribution_mm_d'], color=colors, alpha=0.88,
            height=0.55, edgecolor='white', linewidth=0.5)
    ax.axvline(0, color='k', lw=0.9)

    # value labels on bars
    for val, label in zip(df['mean_contribution_mm_d'], ylabels):
        xoff = 0.005 if val >= 0 else -0.005
        ha   = 'left' if val >= 0 else 'right'
        ax.text(val + xoff, label, f'{val:+.3f}', va='center',
                ha=ha, fontsize=8)

    ax.set_xlabel('Mean contribution to ET\u2080 difference (mm day\u207b\u00b9)')
    ax.set_ylabel('Forcing variable')
    info = (f'Net: {met["bias"]:+.3f} mm day\u207b\u00b9\n'
            f'RMSE = {met["rmse"]:.3f}   r = {met["r"]:.3f}   PBIAS = {met["pbias"]:.1f}%')
    ax.text(0.98, 0.04, info, transform=ax.transAxes, ha='right', va='bottom',
            fontsize=8, bbox=dict(boxstyle='round,pad=0.35', fc='white', alpha=0.8))
    ax.grid(axis='x')
    plt.tight_layout()
    _save('phase3_et0.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 4  ─  GEV return periods
# ══════════════════════════════════════════════════════════════════════════════
def fig_gev():
    df = _tbl('return_period_values.csv')
    Ts = [2, 5, 10, 25, 50, 100]

    fig, ax = plt.subplots(figsize=(6.5, 4))
    for _, row in df.iterrows():
        ds    = row['dataset']
        color = CA if ds == 'AORC' else CN
        qts   = [row[f'T{t}yr_mm']    for t in Ts]
        cilo  = [row[f'T{t}yr_ci_lo'] for t in Ts]
        cihi  = [row[f'T{t}yr_ci_hi'] for t in Ts]
        ax.semilogx(Ts, qts, 'o-', color=color, lw=1.8, ms=5, label=ds)
        ax.fill_between(Ts, cilo, cihi, color=color, alpha=0.12)

    ax.set_xlabel('Return period (yr)')
    ax.set_ylabel('Daily precipitation (mm day\u207b\u00b9)')
    ax.set_xticks(Ts)
    ax.set_xticklabels([str(t) for t in Ts])
    ax.legend()
    ax.grid(which='both', axis='y', alpha=0.3)
    ax.grid(which='major', axis='x', alpha=0.3)
    plt.tight_layout()
    _save('phase4_precip_extremes.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 5  ─  Circular seasonal stats  (R bars + mean DOY bars)
# ══════════════════════════════════════════════════════════════════════════════
def fig_circular():
    df    = _tbl('circular_seasonal_stats.csv')
    vars_ = [v for v in VAR_ORDER if v in df['variable'].values]
    aorc  = df[df['dataset'] == 'AORC'].set_index('variable')
    nld   = df[df['dataset'] == 'NLDAS'].set_index('variable')
    x  = np.arange(len(vars_))
    w  = 0.32

    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))

    # ── Panel A: mean resultant length R ──────────────────────────────────────
    ax = axes[0]
    ra = [aorc.loc[v, 'R'] if v in aorc.index else np.nan for v in vars_]
    rn = [nld.loc[v,  'R'] if v in nld.index  else np.nan for v in vars_]
    ax.bar(x - w/2, ra, w, color=CA, alpha=0.85, label='AORC', edgecolor='white')
    ax.bar(x + w/2, rn, w, color=CN, alpha=0.85, label='NLDAS', edgecolor='white')
    for xi, (a, n) in enumerate(zip(ra, rn)):
        if np.isfinite(a):
            ax.text(xi - w/2, a + 0.01, f'{a:.2f}', ha='center', va='bottom', fontsize=6.5)
        if np.isfinite(n):
            ax.text(xi + w/2, n + 0.01, f'{n:.2f}', ha='center', va='bottom', fontsize=6.5)
    ax.set_xticks(x)
    ax.set_xticklabels([_vlab(v) for v in vars_], rotation=22, ha='right')
    ax.set_ylabel('Mean resultant length $R$\n(0 = uniform,  1 = concentrated)')
    ax.set_ylim(0, min(max(max(ra, default=0), max(rn, default=0)) * 1.25, 1.05))
    ax.legend()
    ax.grid(axis='y')

    # ── Panel B: mean DOY ─────────────────────────────────────────────────────
    ax2 = axes[1]
    da = [aorc.loc[v, 'mean_doy'] if v in aorc.index else np.nan for v in vars_]
    dn = [nld.loc[v,  'mean_doy'] if v in nld.index  else np.nan for v in vars_]
    ax2.bar(x - w/2, da, w, color=CA, alpha=0.85, label='AORC', edgecolor='white')
    ax2.bar(x + w/2, dn, w, color=CN, alpha=0.85, label='NLDAS', edgecolor='white')
    # Month labels on y-axis
    month_ticks = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335]
    month_names = ['Jan','Feb','Mar','Apr','May','Jun',
                   'Jul','Aug','Sep','Oct','Nov','Dec']
    ax2.set_yticks(month_ticks)
    ax2.set_yticklabels(month_names, fontsize=8)
    ax2.set_ylabel('Mean day of annual peak')
    ax2.set_xticks(x)
    ax2.set_xticklabels([_vlab(v) for v in vars_], rotation=22, ha='right')
    ax2.legend()
    ax2.grid(axis='y')

    plt.tight_layout(w_pad=2)
    _save('phase5_circular_seasonal.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 6a  ─  LOYO-CV bias correction  (3 metrics, clean – no anomaly shading)
# ══════════════════════════════════════════════════════════════════════════════
def fig_bias_correction():
    df   = _tbl('bias_correction_loyo.csv')
    yrs  = df['year'].astype(int).values

    metrics = [
        ('raw_rmse',  'qm_rmse',  'lr_rmse',  'RMSE (mm day\u207b\u00b9)'),
        ('raw_r',     'qm_r',     'lr_r',      'Pearson $r$'),
        ('raw_pbias', 'qm_pbias', 'lr_pbias',  'PBIAS (%)'),
    ]

    fig, axes = plt.subplots(1, 3, figsize=(13, 4), sharey=False)

    for ax, (rc, qc, lc, ylabel) in zip(axes, metrics):
        ax.plot(yrs, df[rc].values, 'o-', color='0.55',  lw=1.4, ms=4, label='Raw NLDAS')
        ax.plot(yrs, df[qc].values, 'o-', color=CA,       lw=1.5, ms=4, label='Quantile map.')
        ax.plot(yrs, df[lc].values, 's-', color=CN,       lw=1.4, ms=4, label='Linear reg.')
        ax.set_xlabel('Left-out year')
        ax.set_ylabel(ylabel)
        ax.set_xticks(yrs[::2])
        ax.set_xticklabels(yrs[::2], rotation=45, fontsize=8)
        ax.axhline(0, color='k', lw=0.5, ls=':')
        if 'pbias' in rc:
            ax.axhline(12,  color='green', lw=0.7, ls='--', alpha=0.55, label='\u00b112% target')
            ax.axhline(-12, color='green', lw=0.7, ls='--', alpha=0.55)
        if ax == axes[0]:
            ax.legend(fontsize=8)
        ax.grid(axis='y')

    plt.tight_layout(w_pad=1.5)
    _save('phase6_bias_correction.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 6b  ─  Trend heatmap  (−log10 p, direction arrows)
# ══════════════════════════════════════════════════════════════════════════════
def fig_trends():
    df    = _tbl('trend_tests.csv')
    vars_ = [v for v in VAR_ORDER if v in df['variable'].values]
    dsets = ['AORC', 'NLDAS']
    pmat  = np.full((len(dsets), len(vars_)), np.nan)
    tmat  = {}

    for i, ds in enumerate(dsets):
        for j, v in enumerate(vars_):
            row = df[(df['dataset'] == ds) & (df['variable'] == v)]
            if row.empty:
                continue
            p = float(row['mk_p'].values[0])
            pmat[i, j] = -np.log10(max(p, 1e-4))
            tmat[(i, j)] = (row['mk_trend'].values[0], p)

    fig, ax = plt.subplots(figsize=(9, 2.8))
    im = ax.imshow(pmat, cmap='YlOrRd', vmin=0, vmax=3, aspect='auto')
    cb = plt.colorbar(im, ax=ax,
                      label=r'$-\log_{10}(p)$  [$\geq$2 $\Rightarrow$ $p \leq$0.01]',
                      fraction=0.03, pad=0.02)
    cb.ax.tick_params(labelsize=8)
    ax.set_xticks(range(len(vars_)))
    ax.set_xticklabels([_vlab(v) for v in vars_], rotation=20, ha='right', fontsize=9)
    ax.set_yticks(range(len(dsets)))
    ax.set_yticklabels(dsets, fontsize=9)
    ax.set_xlabel('Variable')

    for (i, j), (trend, p) in tmat.items():
        arrow = '\u2191' if trend == 'increasing' else ('\u2193' if trend == 'decreasing' else '\u2014')
        tc    = 'white' if pmat[i, j] > 2 else 'black'
        ax.text(j, i, f'{arrow}\np={p:.2f}',
                ha='center', va='center', fontsize=7, color=tc)

    ax.grid(False)
    plt.tight_layout()
    _save('phase6_trend_heatmap.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 8  ─  Scale sensitivity  (Southern vs Louisiana, r and RMSE)
# ══════════════════════════════════════════════════════════════════════════════
def fig_scale_sensitivity():
    df    = _tbl('scale_sensitivity.csv')
    vars_ = [v for v in VAR_ORDER if v in df['variable'].values]

    fig, axes = plt.subplots(1, 2, figsize=(9, 4))

    for ax, (metric, ylabel) in zip(axes,
            [('r',    'Pearson $r$  (NLDAS vs AORC)'),
             ('rmse', 'RMSE  (native units)')]):
        for dom, color, marker, lbl in [
            ('southern',  CA, 'o', 'Southern US'),
            ('louisiana', CN, 's', 'Louisiana'),
        ]:
            sub = df[df['domain'] == dom].set_index('variable')
            vals = [sub.loc[v, metric] if v in sub.index else np.nan for v in vars_]
            ax.plot([_vlab(v) for v in vars_], vals,
                    marker=marker, color=color, lw=1.6, ms=7, label=lbl)
        ax.set_xlabel('Variable')
        ax.set_ylabel(ylabel)
        ax.set_xticklabels([_vlab(v) for v in vars_], rotation=20, ha='right')
        ax.legend()
        ax.grid(axis='y')

    plt.tight_layout(w_pad=2)
    _save('phase8_scale_sensitivity.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 9  ─  Intermittency  (3 panels: bar comparison, % diff, seasonal wet frac)
# ══════════════════════════════════════════════════════════════════════════════
def fig_intermittency():
    df   = _tbl('intermittency_comparison.csv')
    asea = _tbl('intermittency_seasonal_aorc.csv')
    nsea = _tbl('intermittency_seasonal_nldas.csv')

    fig, axes = plt.subplots(1, 3, figsize=(13, 4.2))

    # Panel A — absolute comparison of key metrics
    ax = axes[0]
    show = ['wet_day_frac', 'wet_mean_mm', 'wet_spell_mean', 'P90_intensity_mm']
    lbls = ['Wet-day\nfraction', 'Mean wet\nintensity\n(mm/day)',
            'Mean wet\nspell (days)', 'P90 intensity\n(mm/day)']
    sub  = df[df['metric'].isin(show)].set_index('metric').reindex(show)
    x = np.arange(len(show))
    w = 0.32
    ax.bar(x - w/2, sub['aorc'],  w, color=CA, alpha=0.85, label='AORC',  edgecolor='white')
    ax.bar(x + w/2, sub['nldas'], w, color=CN, alpha=0.85, label='NLDAS', edgecolor='white')
    for xi, (a, n) in enumerate(zip(sub['aorc'], sub['nldas'])):
        ax.text(xi - w/2, a + 0.01 * a, f'{a:.2f}', ha='center', va='bottom', fontsize=6.5)
        ax.text(xi + w/2, n + 0.01 * n, f'{n:.2f}', ha='center', va='bottom', fontsize=6.5)
    ax.set_xticks(x)
    ax.set_xticklabels(lbls, fontsize=7.8)
    ax.set_ylabel('Value')
    ax.legend()
    ax.grid(axis='y')

    # Panel B — % difference (all metrics)
    ax2 = axes[1]
    lmap = {
        'wet_day_frac':     'Wet-day fraction',
        'dry_day_frac':     'Dry-day fraction',
        'wet_mean_mm':      'Mean wet intensity',
        'wet_spell_mean':   'Mean wet spell',
        'wet_spell_max':    'Max wet spell',
        'dry_spell_mean':   'Mean dry spell',
        'dry_spell_max':    'Max dry spell',
        'P90_intensity_mm': 'P90 intensity',
        'frac_intense':     'Frac. intense',
        'total_mm':         '20-yr total',
    }
    ylabs  = [lmap.get(m, m) for m in df['metric']]
    colors = [CN if v < 0 else CA for v in df['pct_diff']]
    ax2.barh(ylabs, df['pct_diff'].values, color=colors, alpha=0.82,
             height=0.6, edgecolor='white')
    ax2.axvline(0, color='k', lw=0.9)
    for val, lab in zip(df['pct_diff'].values, ylabs):
        xoff = 0.8 if val >= 0 else -0.8
        ha   = 'left' if val >= 0 else 'right'
        ax2.text(val + xoff, lab, f'{val:+.1f}%', va='center', ha=ha, fontsize=7)
    ax2.set_xlabel('% difference  (NLDAS vs AORC)')
    ax2.grid(axis='x')

    # Panel C — seasonal wet-day fraction
    ax3 = axes[2]
    if 'season' in asea.columns and 'wet_day_frac' in asea.columns:
        seasons = asea['season'].tolist()
        x3 = np.arange(len(seasons))
        ax3.bar(x3 - w/2, asea['wet_day_frac'].values, w,
                color=CA, alpha=0.85, label='AORC', edgecolor='white')
        ax3.bar(x3 + w/2, nsea['wet_day_frac'].values, w,
                color=CN, alpha=0.85, label='NLDAS', edgecolor='white')
        ax3.set_xticks(x3)
        ax3.set_xticklabels(seasons)
        ax3.set_ylabel('Wet-day fraction')
        ax3.legend()
        ax3.grid(axis='y')
    else:
        ax3.axis('off')

    plt.tight_layout(w_pad=1.8)
    _save('phase9_intermittency.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 10a  ─  Spectral power ratio vs period
# ══════════════════════════════════════════════════════════════════════════════
def fig_spectral_ratio():
    df = _tbl('spectral_ratios.csv')
    fig, ax = plt.subplots(figsize=(7, 4))

    pal = {'precip': CA, 'temp': '#d6604d', 'shortwave': '#1a9641'}
    for var, color in pal.items():
        sub = (df[(df['variable'] == var)
                  & df['period_months'].apply(np.isfinite)
                  & (df['period_months'] > 0)
                  & (df['period_months'] < 60)]
               .sort_values('period_months'))
        if sub.empty:
            continue
        ax.plot(sub['period_months'], sub['spectral_ratio'],
                color=color, lw=1.8, label=_vlab(var))

    ax.axhline(1.0, color='k', lw=0.9, ls='--', alpha=0.7)
    ax.set_xlabel('Period (months)')
    ax.set_ylabel('NLDAS / AORC spectral power ratio')
    ax.legend()
    ax.text(0.98, 0.97, '>1 = NLDAS more energetic',
            transform=ax.transAxes, ha='right', va='top',
            fontsize=8, color='0.4')
    ax.grid(axis='y')
    plt.tight_layout()
    _save('phase10_spectral_ratio.png')


# ══════════════════════════════════════════════════════════════════════════════
# Fig 10b  ─  Dominant spectral peak relative power
# ══════════════════════════════════════════════════════════════════════════════
def fig_spectral_peaks():
    df   = _tbl('spectral_peaks.csv')
    idx  = df.groupby(['variable', 'dataset'])['relative_power'].idxmax()
    top  = df.loc[idx].reset_index(drop=True)

    vars_ = [v for v in VAR_ORDER if v in top['variable'].values]
    x = np.arange(len(vars_))
    w = 0.32
    aorc_t = top[top['dataset'] == 'AORC'].set_index('variable')
    nld_t  = top[top['dataset'] == 'NLDAS'].set_index('variable')

    fig, ax = plt.subplots(figsize=(7, 4))
    rpa = [aorc_t.loc[v, 'relative_power'] if v in aorc_t.index else np.nan for v in vars_]
    rpn = [nld_t.loc[v,  'relative_power'] if v in nld_t.index  else np.nan for v in vars_]
    ax.bar(x - w/2, rpa, w, color=CA, alpha=0.85, label='AORC',  edgecolor='white')
    ax.bar(x + w/2, rpn, w, color=CN, alpha=0.85, label='NLDAS', edgecolor='white')
    ax.set_xticks(x)
    ax.set_xticklabels([_vlab(v) for v in vars_], rotation=20, ha='right')
    ax.set_ylabel('Relative power at dominant period')
    ax.legend()
    ax.grid(axis='y')
    plt.tight_layout()
    _save('phase10_spectra.png')


# ══════════════════════════════════════════════════════════════════════════════
# Synthesis  ─  4-panel cross-pipeline overview
# ══════════════════════════════════════════════════════════════════════════════
def fig_synthesis():
    bm  = _tbl('bias_metrics.csv')
    et  = _tbl('et0_sensitivity.csv')
    rat = _tbl('spectral_ratios.csv')
    trd = _tbl('trend_tests.csv')

    fig = plt.figure(figsize=(12, 9))
    gs  = gridspec.GridSpec(2, 2, figure=fig, hspace=0.42, wspace=0.38)

    # ── A: Pearson r per variable ─────────────────────────────────────────────
    ax_a = fig.add_subplot(gs[0, 0])
    ann  = bm[bm['season'] == 'All'].set_index('variable')
    vars_a = [v for v in VAR_ORDER if v in ann.index]
    rs   = [ann.loc[v, 'r'] for v in vars_a]
    pb   = [ann.loc[v, 'pbias'] for v in vars_a]
    ylbs = [_vlab(v) for v in vars_a]
    bars = ax_a.barh(ylbs, rs, color=CA, alpha=0.82, height=0.55)
    ax_a.axvline(0.75, color='green', lw=1.0, ls='--', alpha=0.65, label='$r$=0.75')
    for bar, r_val in zip(bars, rs):
        ax_a.text(r_val + 0.01, bar.get_y() + bar.get_height() / 2,
                  f'{r_val:.2f}', va='center', fontsize=7.5)
    ax_a.set_xlabel('Pearson $r$  (NLDAS vs AORC, annual)')
    ax_a.set_ylabel('Variable')
    ax_a.legend(fontsize=8)
    ax_a.grid(axis='x')

    # ── B: ET₀ attribution ───────────────────────────────────────────────────
    ax_b = fig.add_subplot(gs[0, 1])
    et_s = et.sort_values('mean_contribution_mm_d')
    cbs  = [CA if v > 0 else CN for v in et_s['mean_contribution_mm_d']]
    ylbs_b = et_s['variable'].map(VAR_LABELS).fillna(et_s['variable'])
    ax_b.barh(ylbs_b, et_s['mean_contribution_mm_d'], color=cbs,
              alpha=0.85, height=0.55, edgecolor='white')
    ax_b.axvline(0, color='k', lw=0.9)
    ax_b.set_xlabel('ET\u2080 contribution  (mm day\u207b\u00b9)')
    ax_b.set_ylabel('Forcing variable')
    ax_b.grid(axis='x')

    # ── C: Spectral ratio ─────────────────────────────────────────────────────
    ax_c = fig.add_subplot(gs[1, 0])
    pal = {'precip': CA, 'temp': '#d6604d', 'shortwave': '#1a9641'}
    for var, color in pal.items():
        sub = (rat[(rat['variable'] == var)
                   & rat['period_months'].apply(np.isfinite)
                   & (rat['period_months'] > 0)
                   & (rat['period_months'] < 50)]
               .sort_values('period_months'))
        if sub.empty:
            continue
        ax_c.plot(sub['period_months'], sub['spectral_ratio'],
                  color=color, lw=1.6, label=_vlab(var))
    ax_c.axhline(1.0, color='k', lw=0.8, ls='--')
    ax_c.set_xlabel('Period (months)')
    ax_c.set_ylabel('NLDAS / AORC spectral power ratio')
    ax_c.legend()
    ax_c.grid(axis='y')

    # ── D: Trend significance heatmap ─────────────────────────────────────────
    ax_d = fig.add_subplot(gs[1, 1])
    vars_d = [v for v in VAR_ORDER if v in trd['variable'].values]
    dsets  = ['AORC', 'NLDAS']
    pmat   = np.full((len(dsets), len(vars_d)), np.nan)
    tmap   = {}
    for i, ds in enumerate(dsets):
        for j, v in enumerate(vars_d):
            row = trd[(trd['dataset'] == ds) & (trd['variable'] == v)]
            if row.empty:
                continue
            p = float(row['mk_p'].values[0])
            pmat[i, j] = -np.log10(max(p, 1e-4))
            tmap[(i, j)] = (row['mk_trend'].values[0], p)

    im = ax_d.imshow(pmat, cmap='YlOrRd', vmin=0, vmax=3, aspect='auto')
    plt.colorbar(im, ax=ax_d, label=r'$-\log_{10}(p)$', shrink=0.85,
                 fraction=0.03)
    ax_d.set_xticks(range(len(vars_d)))
    ax_d.set_xticklabels([_vlab(v) for v in vars_d], rotation=22,
                          ha='right', fontsize=8)
    ax_d.set_yticks(range(len(dsets)))
    ax_d.set_yticklabels(dsets)
    for (i, j), (trend, p) in tmap.items():
        arrow = '\u2191' if trend == 'increasing' else ('\u2193' if trend == 'decreasing' else '\u2014')
        tc    = 'white' if pmat[i, j] > 2 else 'black'
        ax_d.text(j, i, f'{arrow}\np={p:.2f}',
                  ha='center', va='center', fontsize=7, color=tc)
    ax_d.grid(False)

    # Panel labels (A B C D)
    for ax, lbl in [(ax_a, '(A)'), (ax_b, '(B)'), (ax_c, '(C)'), (ax_d, '(D)')]:
        ax.text(-0.10, 1.04, lbl, transform=ax.transAxes,
                fontsize=11, fontweight='bold', va='bottom')

    _save('synthesis_figure.png')


# ══════════════════════════════════════════════════════════════════════════════
if __name__ == '__main__':
    print(f'Generating clean figures -> {FIG_DIR}\n')
    fig_climatology();        print()
    fig_taylor();             print()
    fig_bias_heatmap();       print()
    fig_et0_sensitivity();    print()
    fig_gev();                print()
    fig_circular();           print()
    fig_bias_correction();    print()
    fig_trends();             print()
    fig_scale_sensitivity();  print()
    fig_intermittency();      print()
    fig_spectral_ratio();     print()
    fig_spectral_peaks();     print()
    fig_synthesis();          print()
    print('\nDone.')
