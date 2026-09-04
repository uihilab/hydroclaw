"""
run_pipeline.py — HydroSuiteAnalysis Master Orchestrator
=========================================================
Runs all 10 analysis phases using the pipeline modules.
Reads from external drive; writes results to external drive.
Paths are defined in notebooks/ext_config.py — do not change them here.

Usage
-----
  python scripts/run_pipeline.py --all              # full 2001-2020 + both decades + all annual
  python scripts/run_pipeline.py --full             # 2001-2020 single run
  python scripts/run_pipeline.py --decades          # both 2001-2010 and 2011-2020
  python scripts/run_pipeline.py --decade 1         # 2001-2010 only
  python scripts/run_pipeline.py --decade 2         # 2011-2020 only
  python scripts/run_pipeline.py --year 2005        # single year
  python scripts/run_pipeline.py --years 2001-2010  # annual for each year in range
  python scripts/run_pipeline.py --dry-run --full   # path/count check, no computation

Cache
-----
  After the first full load, the DataFrame is cached as a parquet file
  inside the results directory (df_cache.parquet). Any subsequent
  --phases run loads the parquet in seconds instead of re-reading
  all NetCDF files.

  To force a fresh load from NetCDF (e.g. after fixing source files):
    python scripts/run_pipeline.py --full --rebuild-cache
"""

import os, sys, argparse, time, json, traceback, warnings, re
from datetime import datetime

import numpy as np
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
from scipy.stats import gaussian_kde, genextreme as gev

# Disable all titles for publication-ready figures
plt.rcParams.update({
    'axes.titlesize': 0,
    'axes.titlepad': 0,
    'figure.titlesize': 0
})

warnings.filterwarnings('ignore')

# ── Global plot style ───────────────────────────────────────────────────────
plt.rcParams.update({
    'axes.grid'      : True,
    'grid.alpha'     : 0.35,
    'grid.linestyle' : '--',
    'grid.linewidth' : 0.6,
    'grid.color'     : '#888888',
    'axes.axisbelow' : True,   # grid behind data
})

# ── Module paths ───────────────────────────────────────────────────────────────
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

sys.path.insert(0, os.path.join(_ROOT, 'scripts'))

from ext_config import EXT
from pipeline.loaders  import load_period, load_spatial_grid
from pipeline.et_calc  import compute_et0_series, et0_sensitivity
from pipeline import stats as ST

# ── Config ─────────────────────────────────────────────────────────────────────
LAT_DEG  = 31.0   # representative latitude for PM-ET₀ (Louisiana centroid)

VAR_LABELS = {
    'precip': 'Precipitation',
    'temp': 'Temperature',
    'shortwave': 'Shortwave',
    'longwave': 'Longwave',
    'specific_humidity': 'Sp. Humidity',
    'wind_2m': '2-m Wind',
    'surface_pressure': 'Pressure'
}

ALL_VARS = ['precip', 'temp', 'shortwave', 'longwave', 'specific_humidity', 'wind_2m', 'surface_pressure']
COLORS   = {'aorc': 'steelblue', 'nldas': 'tomato'}


# ── Logging ────────────────────────────────────────────────────────────────────
def log(msg, level='INFO'):
    print(f'[{datetime.now().strftime("%H:%M:%S")}] [{level}] {msg}', flush=True)


# ── GeoJSON helper ─────────────────────────────────────────────────────────────
def draw_geojson(ax, path, color='black', lw=1.0, label=None):
    if not path or not os.path.exists(path): return
    with open(path) as fh: gj = json.load(fh)
    feats = gj.get('features', [gj])
    first = True
    for feat in feats:
        geom = feat.get('geometry', feat)
        polys = geom['coordinates']
        if geom['type'] == 'Polygon': polys = [polys]
        for poly in polys:
            for ring in poly:
                c = np.array(ring)
                ax.plot(c[:,0], c[:,1], color=color, lw=lw,
                        label=(label if first else None))
                first = False


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 1 — Climatological Characterization
# ══════════════════════════════════════════════════════════════════════════════
def phase1_climatology(df: pd.DataFrame, period: str):
    log('Phase 1: Climatological Characterization')
    records = []
    for var in ALL_VARS:
        for ds in ['aorc', 'nldas']:
            col = f'{var}_{ds}'
            if col not in df: continue
            s = df[col].dropna()
            records.append(dict(variable=var, dataset=ds.upper(),
                                n=len(s), mean=s.mean(), std=s.std(),
                                cv=s.std()/s.mean() if s.mean() else np.nan,
                                min=s.min(), max=s.max()))
    if records:
        pd.DataFrame(records).round(4).to_csv(EXT.tbl_path(period, 'climatology_stats.csv'), index=False)

    # Monthly climatology plots (one per variable)
    n_vars = len(ALL_VARS)
    fig, axes = plt.subplots(3, 3, figsize=(16, 12))
    for idx, var in enumerate(ALL_VARS):
        ax = axes.flat[idx]
        x = np.arange(1, 13)
        for ds, color in COLORS.items():
            col = f'{var}_{ds}'
            if col not in df: continue
            mon = df[col].groupby(df.index.month).mean()
            ax.bar(x + (0.2 if ds == 'nldas' else -0.2), mon.reindex(range(1,13)).fillna(0),
                   0.4, color=color, alpha=0.8, label=ds.upper())
        ax.set_xticks(x)
        ax.set_xticklabels(['J','F','M','A','M','J','J','A','S','O','N','D'], fontsize=7)
        ax.set_ylabel(var, fontsize=8); ax.legend(fontsize=7)
    for ax in axes.flat[n_vars:]: ax.set_visible(False)
    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase1_monthly_climatology.png'), dpi=150)
    plt.close(fig)
    log('  Phase 1 done')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 2 — Inter-Dataset Bias Analysis + Taylor Diagram
# ══════════════════════════════════════════════════════════════════════════════
def phase2_bias(df: pd.DataFrame, period: str):
    log('Phase 2: Inter-Dataset Bias Analysis')
    seasons   = ST.seasonal_split(df)
    bias_rows = []

    # ── Per-variable metrics + error PDFs ──────────────────────────────────────
    n_vars = len(ALL_VARS)
    fig_pdf, axes_pdf = plt.subplots(3, 3, figsize=(16, 12))

    for idx, var in enumerate(ALL_VARS):
        ca, cn = f'{var}_aorc', f'{var}_nldas'
        if ca not in df or cn not in df: continue
        both = df[[ca, cn]].dropna()

        # Overall metrics
        m = ST.bias_metrics(both[ca].values, both[cn].values)
        bias_rows.append(dict(variable=var, season='All', **m))

        # Seasonal metrics
        for sname, sdf in seasons.items():
            sb = sdf[[ca, cn]].dropna() if ca in sdf and cn in sdf else pd.DataFrame()
            if not sb.empty:
                sm = ST.bias_metrics(sb[ca].values, sb[cn].values)
                bias_rows.append(dict(variable=var, season=sname, **sm))

        # Error PDF
        ax = axes_pdf.flat[idx]
        errors = both[cn].values - both[ca].values
        ST.error_pdf(ax, errors, label=VAR_LABELS.get(var, var), color='purple')
        for sname, sdf in seasons.items():
            sb = sdf[[ca, cn]].dropna() if ca in sdf and cn in sdf else pd.DataFrame()
            if not sb.empty:
                se = sb[cn].values - sb[ca].values
                col = {'DJF':'royalblue','MAM':'seagreen','JJA':'orange','SON':'brown'}.get(sname,'grey')
                ST.error_pdf(ax, se, label=sname, color=col)
        ax.set_ylabel(f'{VAR_LABELS.get(var, var)} error density', fontsize=8)

    for ax in axes_pdf.flat[n_vars:]: ax.set_visible(False)
    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig_pdf.savefig(EXT.fig_path(period, 'phase2_error_pdfs.png'), dpi=150)
    plt.close(fig_pdf)

    # Bias metrics CSV
    if bias_rows:
        pd.DataFrame(bias_rows).round(4).to_csv(
            EXT.tbl_path(period, 'bias_metrics.csv'), index=False)

    # ── Taylor diagram (all vars on one panel, each var z-normalised) ──────────
    fig_td = plt.figure(figsize=(9, 9))
    ax_td  = fig_td.add_subplot(111, projection='polar')
    # Build (label, ref_zscore, sim_zscore) triples so all vars share one scale
    td_sims = []   # list of (label, sim_z_array)
    td_ref  = None
    for var in ALL_VARS:
        ca, cn = f'{var}_aorc', f'{var}_nldas'
        if ca not in df or cn not in df: continue
        both = df[[ca, cn]].dropna()
        if len(both) < 10: continue
        mu_ref  = both[ca].mean()
        sig_ref = both[ca].std()
        if sig_ref == 0: continue
        ref_z = (both[ca].values - mu_ref) / sig_ref
        sim_z = (both[cn].values - mu_ref) / sig_ref   # same scale as ref
        if td_ref is None:
            td_ref = ref_z
        # Pad / trim to match td_ref length via common index alignment
        td_sims.append((var, sim_z))
    if td_ref is not None and td_sims:
        # Trim all sim arrays to the same length as td_ref to avoid shape mismatches
        n = len(td_ref)
        td_sims_trimmed = [(lbl, arr[:n] if len(arr) >= n else np.pad(arr, (0, n - len(arr)), constant_values=np.nan))
                           for lbl, arr in td_sims]
        ST.taylor_diagram(ax_td, td_ref, td_sims_trimmed,
                          title=f'Taylor Diagram — {period}\n(z-normalised per variable)')
    fig_td.savefig(EXT.fig_path(period, 'phase2_taylor.png'), dpi=150, bbox_inches='tight')
    plt.close(fig_td)

    log('  Phase 2 done')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 3 — Penman-Monteith ET₀ + Sensitivity
# ══════════════════════════════════════════════════════════════════════════════
def phase3_et0(df: pd.DataFrame, period: str):
    log('Phase 3: Penman-Monteith ET₀')
    df['et0_aorc']  = compute_et0_series(df, 'aorc',  LAT_DEG)
    df['et0_nldas'] = compute_et0_series(df, 'nldas', LAT_DEG)

    both = df[['et0_aorc','et0_nldas']].dropna()
    if both.empty:
        log('  No ET₀ computed — check input variables', 'WARN'); return

    # Save time series
    both.to_csv(EXT.tbl_path(period, 'et0_timeseries.csv'))

    # Metrics
    m = ST.bias_metrics(both['et0_aorc'].values, both['et0_nldas'].values)
    log(f'  ET₀ RMSE={m["rmse"]:.3f} mm/d  r={m["r"]:.3f}  PBias={m["pbias"]:.1f}%')
    pd.DataFrame([{'variable':'et0',**m}]).to_csv(
        EXT.tbl_path(period, 'et0_metrics.csv'), index=False)

    # Sensitivity decomposition
    sens = et0_sensitivity(df, ref='aorc', eval_='nldas', lat_deg=LAT_DEG)
    sens.to_csv(EXT.tbl_path(period, 'et0_sensitivity.csv'), index=False)

    # ── Figure ────────────────────────────────────────────────────────────────
    fig = plt.figure(figsize=(16, 10))
    gs  = gridspec.GridSpec(2, 3, figure=fig)

    # Time series
    ax1 = fig.add_subplot(gs[0, :2])
    mon = both.resample('ME').mean()
    ax1.plot(mon.index, mon['et0_aorc'],  label='AORC',  color='steelblue', lw=1.5)
    ax1.plot(mon.index, mon['et0_nldas'], label='NLDAS', color='tomato',    lw=1.5)
    ax1.set_ylabel('mm/day'); ax1.legend()
    ax1.tick_params(axis='x', rotation=35)

    # Seasonal climatology
    ax2 = fig.add_subplot(gs[0, 2])
    mon_mean = both.groupby(both.index.month).mean()
    x = np.arange(1, 13)
    ax2.bar(x-0.2, mon_mean['et0_aorc'],  0.4, color='steelblue', alpha=0.85, label='AORC')
    ax2.bar(x+0.2, mon_mean['et0_nldas'], 0.4, color='tomato',    alpha=0.85, label='NLDAS')
    ax2.set_xticks(x)
    ax2.set_xticklabels(['J','F','M','A','M','J','J','A','S','O','N','D'], fontsize=8)
    ax2.set_ylabel('mm/day'); ax2.legend(fontsize=8)

    # Sensitivity bar chart
    ax3 = fig.add_subplot(gs[1, :2])
    if not sens.empty:
        colors_s = ['steelblue' if v > 0 else 'tomato' for v in sens['mean_contribution_mm_d']]
        ax3.barh(sens['variable'], sens['mean_contribution_mm_d'], color=colors_s, alpha=0.85)
        ax3.axvline(0, color='k', lw=0.8)
        ax3.set_xlabel('Contribution to ET₀ bias (mm/day)')
    for ax in [ax3]:
        ax.invert_yaxis()

    # Rad vs aero term comparison
    ax4 = fig.add_subplot(gs[1, 2])
    errors = both['et0_nldas'].values - both['et0_aorc'].values
    ST.error_pdf(ax4, errors, label='ET₀ error', color='purple')
    ax4.set_ylabel('Density')

    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase3_et0.png'), dpi=150)
    plt.close(fig)
    log('  Phase 3 done')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 4 — Precipitation Extremes
# ══════════════════════════════════════════════════════════════════════════════
def phase4_extremes(df: pd.DataFrame, period: str):
    log('Phase 4: Precipitation Extremes')

    fig = plt.figure(figsize=(16, 10))
    gs  = gridspec.GridSpec(2, 3, figure=fig)

    seasons = ST.seasonal_split(df)
    records = []

    for pidx, (col, lbl, color) in enumerate([
        ('precip_aorc','AORC','steelblue'), ('precip_nldas','NLDAS','tomato')
    ]):
        if col not in df: continue
        ser = df[col].dropna()

        # Seasonal cycle
        ax1 = fig.add_subplot(gs[0, pidx])
        mon_mean = ser.groupby(ser.index.month).mean()
        ax1.bar(np.arange(1,13), mon_mean.reindex(range(1,13)).fillna(0),
                color=color, alpha=0.85)
        ax1.set_xticks(range(1,13))
        ax1.set_xticklabels(['J','F','M','A','M','J','J','A','S','O','N','D'], fontsize=7)
        ax1.set_ylabel('mm/day')

        # PDF
        ax2 = fig.add_subplot(gs[1, pidx])
        vals = ser.values
        vals_pos = vals[vals > 0.1]
        if len(vals_pos) > 10:
            kde = gaussian_kde(vals_pos, bw_method='scott')
            x   = np.linspace(0, np.percentile(vals_pos,99), 300)
            ax2.fill_between(x, kde(x), alpha=0.35, color=color)
            ax2.plot(x, kde(x), color=color, lw=1.5)
        ax2.set_xlabel('mm/day'); ax2.set_ylabel('Density')

        # GEV return period
        ann_max = ser.resample('YE').max().dropna()
        if len(ann_max) >= 3:
            c_, loc_, scale_ = gev.fit(ann_max.values)
            T   = np.array([2, 5, 10, 25, 50, 100])
            rp  = gev.ppf(1 - 1/T, c_, loc_, scale_)
            rec = {'dataset': lbl, 'n_years': len(ann_max)}
            for t, v in zip(T, rp):
                rec[f'T{t}yr_mm'] = round(float(v), 2)
            # Bootstrap 90% CI (n=500)
            try:
                rng = np.random.default_rng(42)
                boot = np.full((500, len(T)), np.nan)
                data_v = ann_max.values
                for b in range(500):
                    samp = rng.choice(data_v, size=len(data_v), replace=True)
                    try:
                        bc, bl, bs = gev.fit(samp)
                        boot[b] = gev.ppf(1 - 1/T, bc, bl, bs)
                    except Exception:
                        pass
                for ti, t in enumerate(T):
                    rec[f'T{t}yr_ci_lo'] = round(float(np.nanpercentile(boot[:, ti], 5)), 2)
                    rec[f'T{t}yr_ci_hi'] = round(float(np.nanpercentile(boot[:, ti], 95)), 2)
            except Exception:
                pass
            records.append(rec)

    # Return period curves together
    ax3 = fig.add_subplot(gs[:, 2])
    gev_plotted = 0
    for col, lbl, color in [('precip_aorc','AORC','steelblue'),('precip_nldas','NLDAS','tomato')]:
        if col not in df: continue
        ann_max = df[col].dropna().resample('YE').max().dropna()
        if len(ann_max) < 3:
            log(f'  GEV skipped for {lbl}: only {len(ann_max)} year(s) of data (need >= 3)', 'WARN')
            continue
        c_, loc_, scale_ = gev.fit(ann_max.values)
        T_range = np.linspace(1.01, 120, 300)
        ax3.semilogx(T_range, gev.ppf(1-1/T_range, c_, loc_, scale_),
                     color=color, lw=2, label=f'{lbl} GEV (n={len(ann_max)}yr)')
        # Empirical plotting positions (Weibull)
        emp_T = (len(ann_max) + 1) / np.arange(1, len(ann_max) + 1)
        ax3.scatter(emp_T, sorted(ann_max.values, reverse=True),
                    color=color, s=25, zorder=5, alpha=0.75)
        gev_plotted += 1
    if gev_plotted == 0:
        ax3.text(0.5, 0.5, 'Insufficient years\nfor GEV fit (need >= 3)',
                 ha='center', va='center', transform=ax3.transAxes, fontsize=10, color='grey')
    ax3.set_xlabel('Return period (yr)'); ax3.set_ylabel('Precip (mm/day)')
    ax3.legend()

    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase4_precip_extremes.png'), dpi=150)
    plt.close(fig)

    if records:
        pd.DataFrame(records).to_csv(EXT.tbl_path(period, 'return_period_values.csv'), index=False)
    log('  Phase 4 done')



# ══════════════════════════════════════════════════════════════════════════════
# PHASE 5 — Circular Seasonal Statistics
# ══════════════════════════════════════════════════════════════════════════════
def phase5_circular_seasonal(df: pd.DataFrame, period: str):
    log('Phase 5: Circular Seasonal Statistics')

    circ_stats = ST.circular_stats_by_variable(df, ALL_VARS + ['et0'])
    circ_stats.to_csv(EXT.tbl_path(period, 'circular_seasonal_stats.csv'), index=False)
    log(f'  Circular stats: {len(circ_stats)} rows')

    # ── Polar rose plots: one panel per variable ───────────────────────────────
    vars_to_plot = [v for v in ALL_VARS + ['et0'] if
                    any(f'{v}_{ds}' in df.columns for ds in ['aorc','nldas'])]
    n = len(vars_to_plot)
    ncols = 3; nrows = (n + ncols - 1) // ncols
    fig, axes = plt.subplots(nrows, ncols, figsize=(16, 5 * nrows),
                             subplot_kw=dict(projection='polar'))
    axes = np.array(axes).flatten()

    for idx, var in enumerate(vars_to_plot):
        ax = axes[idx]
        for ds, color in COLORS.items():
            col = f'{var}_{ds}'
            if col in df:
                ST.polar_climatology_plot(ax, df, col, label=ds.upper(), color=color)
        # removed set_title   # polar axes: title is the correct label hook

    for ax in axes[n:]: ax.set_visible(False)
    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase5_circular_seasonal.png'), dpi=150, bbox_inches='tight')
    plt.close(fig)

    # ── Mean Resultant Length comparison bar chart ─────────────────────────────
    if not circ_stats.empty and 'R' in circ_stats.columns:
        fig2, ax2 = plt.subplots(figsize=(10, 5))
        for ds, color in [('AORC','steelblue'),('NLDAS','tomato')]:
            sub = circ_stats[circ_stats['dataset']==ds]
            if sub.empty: continue
            x = np.arange(len(sub))
            ax2.bar(x + (0 if ds=='AORC' else 0.35), sub['R'].values,
                    0.35, label=ds, color=color, alpha=0.85)
            if ax2.get_xlim()[1] < len(sub):
                ax2.set_xticks(np.arange(len(sub)) + 0.175)
                ax2.set_xticklabels(sub['variable'].tolist(), rotation=35, ha='right')
        ax2.set_xlabel('Variable'); ax2.set_ylabel('Mean Resultant Length R\n(0=uniform, 1=concentrated)')
        ax2.axhline(0.5, color='k', linestyle='--', lw=0.8, alpha=0.5)
        ax2.legend()
        plt.tight_layout()
        fig2.savefig(EXT.fig_path(period, 'phase5_seasonal_concentration.png'), dpi=150)
        plt.close(fig2)

    log('  Phase 5 done')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 6 — Long-term Trends + Bias Correction
# ══════════════════════════════════════════════════════════════════════════════
def phase6_trends_biascorr(df: pd.DataFrame, period: str):
    log('Phase 6: Trends + Bias Correction')

    # ── Mann-Kendall + Pettitt ─────────────────────────────────────────────────
    trend_rows = []
    for var in ALL_VARS + ['et0']:
        for ds in ['aorc', 'nldas']:
            col = f'{var}_{ds}'
            if col not in df: continue
            monthly = df[col].resample('ME').mean().dropna()
            if len(monthly) < 12: continue
            mk = ST.mann_kendall(monthly)
            pt = ST.pettitt_test(monthly)
            trend_rows.append(dict(variable=var, dataset=ds.upper(),
                                   mk_trend=mk['trend'], mk_p=mk['p_value'],
                                   mk_slope_per_mo=mk['slope'],
                                   pettitt_p=pt['p_value'],
                                   pettitt_date=str(pt['change_point_date'])))

    if trend_rows:
        pd.DataFrame(trend_rows).to_csv(EXT.tbl_path(period, 'trend_tests.csv'), index=False)

    # ── Rolling anomaly plot ───────────────────────────────────────────────────
    # Physical bounds for clipping obvious fill-value leakage
    _BOUNDS = {
        'precip': (0, 30), 'temp': (240, 330), 'shortwave': (0, 500),
        'longwave': (150, 550), 'pressure': (80000, 110000),
        'specific_humidity': (0, 0.04), 'wind_2m': (0, 25),
    }

    def _flag_artifact_years(mon_series, z_thresh=2.5):
        """
        NaN out months belonging to years whose annual mean deviates
        more than z_thresh standard deviations from the multi-year mean.
        Catches systematic inter-annual data artifacts (e.g. NLDAS pressure
        2013, AORC wind 2018-2020) that are within physical bounds but
        represent known processing discontinuities.
        """
        ann = mon_series.resample('YE').mean().dropna()
        if len(ann) < 5:
            return mon_series
        mu, sigma = ann.mean(), ann.std()
        if sigma == 0:
            return mon_series
        bad_years = ann.index.year[np.abs((ann - mu) / sigma) > z_thresh]
        if len(bad_years) == 0:
            return mon_series
        cleaned = mon_series.copy()
        for yr in bad_years:
            cleaned[cleaned.index.year == yr] = np.nan
        return cleaned

    # AORC wind_2m has a documented source-data discontinuity starting 2018
    # (systematic reduction in the raw NOAA AORC v1.1 product)
    _AORC_WIND_BREAK = pd.Timestamp('2018-01-01')

    fig, axes = plt.subplots(4, 2, figsize=(14, 12))
    plot_vars = [v for v in ALL_VARS if any(f'{v}_{ds}' in df.columns for ds in ['aorc','nldas'])]
    for idx, var in enumerate(plot_vars[:8]):
        ax = axes.flat[idx]
        lo, hi = _BOUNDS.get(var, (-1e9, 1e9))
        for ds, color in COLORS.items():
            col = f'{var}_{ds}'
            if col not in df: continue
            mon = df[col].resample('ME').mean()
            # Step 1: physical bounds (fill-value leakage)
            mon = mon.where((mon >= lo) & (mon <= hi))
            # Step 2: inter-annual z-score filter (processing discontinuities)
            mon = _flag_artifact_years(mon)
            # Step 3: for AORC wind, mask post-2018 to avoid structural artifact
            if var == 'wind_2m' and ds == 'aorc':
                mon_pre  = mon[mon.index < _AORC_WIND_BREAK]
                mon_post = mon[mon.index >= _AORC_WIND_BREAK]
                clim_pre = mon_pre.groupby(mon_pre.index.month).transform('mean')
                anom_pre = (mon_pre - clim_pre).dropna()
                if len(anom_pre) >= 3:
                    roll_pre = anom_pre.rolling(12, min_periods=6).mean()
                    ax.plot(roll_pre.index, roll_pre.values, color=color, lw=1.4, label=ds.upper())
                # Annotate the discontinuity
                ax.axvline(_AORC_WIND_BREAK, color='red', lw=1.2, linestyle='--', alpha=0.7)
                ax.text(_AORC_WIND_BREAK, ax.get_ylim()[0] if ax.get_ylim()[0] != 0 else -0.1,
                        ' AORC\n data\n break', color='red', fontsize=6, va='bottom')
                continue
            clim_aligned = mon.groupby(mon.index.month).transform('mean')
            anom = (mon - clim_aligned).dropna()
            if len(anom) < 3: continue
            roll = anom.rolling(12, min_periods=6).mean()
            ax.plot(roll.index, roll.values, color=color, lw=1.4, label=ds.upper())
            mk = ST.mann_kendall(anom)
            if mk.get('trend', 'no trend') != 'no trend':
                ax.set_facecolor('#fff8f0')
        ax.axhline(0, color='k', lw=0.6, linestyle=':')
        ax.set_ylabel(var, fontsize=8)
        ax.legend(fontsize=7)
        ax.tick_params(axis='x', labelsize=7)
    for ax in axes.flat[len(plot_vars):]: ax.set_visible(False)
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase6_rolling_anomalies.png'), dpi=150)
    plt.close(fig)

    # ── Bias correction: QM + Linear on precipitation ─────────────────────────
    if 'precip_aorc' not in df or 'precip_nldas' not in df:
        log('  Skipping bias correction — no precip overlap', 'WARN'); return

    from scipy import stats as spstats
    both = df[['precip_aorc','precip_nldas']].dropna()
    if len(both) < 60:
        log('  Insufficient overlap for bias correction', 'WARN'); return

    aorc_vals  = both['precip_aorc'].values
    nldas_vals = both['precip_nldas'].values
    years      = both.index.year.unique()

    loyo_rows = []
    for yr in years:
        mask_test  = both.index.year == yr
        mask_train = ~mask_test
        if mask_train.sum() < 30: continue
        at, nt = aorc_vals[mask_train], nldas_vals[mask_train]
        av, nv = aorc_vals[mask_test],  nldas_vals[mask_test]

        # Quantile Mapping
        pct  = np.linspace(0, 100, 101)
        qa   = np.percentile(at, pct)
        qn   = np.percentile(nt, pct)
        qm_p = np.interp(nv, qn, qa)

        # Linear Regression
        sl, ic, *_ = spstats.linregress(nt, at)
        lr_p = sl * nv + ic

        def _m(pred, obs):
            msk = np.isfinite(pred) & np.isfinite(obs)
            if msk.sum() < 2: return np.nan, np.nan, np.nan
            rm = float(np.sqrt(np.mean((pred[msk]-obs[msk])**2)))
            r_ = float(np.corrcoef(pred[msk], obs[msk])[0,1])
            pb = float((pred[msk].mean()-obs[msk].mean())/obs[msk].mean()*100) if obs[msk].mean() else np.nan
            return rm, r_, pb

        raw_m = _m(nv, av); qm_m = _m(qm_p, av); lr_m = _m(lr_p, av)
        loyo_rows.append(dict(year=yr,
            raw_rmse=raw_m[0], raw_r=raw_m[1], raw_pbias=raw_m[2],
            qm_rmse=qm_m[0],   qm_r=qm_m[1],   qm_pbias=qm_m[2],
            lr_rmse=lr_m[0],   lr_r=lr_m[1],   lr_pbias=lr_m[2]))

    if loyo_rows:
        res = pd.DataFrame(loyo_rows)
        res.to_csv(EXT.tbl_path(period, 'bias_correction_loyo.csv'), index=False)

        fig_bc, axes_bc = plt.subplots(1, 3, figsize=(14, 4))
        year_vals = res['year'].astype(int).values
        for ax, metric, lbl in zip(axes_bc,
                                   ['rmse', 'r', 'pbias'],
                                   ['RMSE (mm/day)', 'Pearson r', '% Bias']):
            for col, clr, nlbl in [
                (f'raw_{metric}','grey','Raw'),
                (f'qm_{metric}','steelblue','QM'),
                (f'lr_{metric}','tomato','Linear'),
            ]:
                if col in res:
                    ax.plot(year_vals, res[col].values, 'o-', color=clr, label=nlbl, markersize=5)
            ax.set_xlabel('Left-out year')
            ax.set_ylabel(lbl)
            ax.set_xticks(year_vals[::2])          # every other year for legibility
            ax.set_xticklabels(year_vals[::2], rotation=45, fontsize=8)
            ax.legend(fontsize=8)
            ax.grid(axis='y', alpha=0.3)
            if metric == 'pbias':
                ax.axhline(0, color='k', lw=0.8, linestyle=':')
                ax.axhline(10,  color='green', lw=0.6, linestyle='--', alpha=0.6)
                ax.axhline(-10, color='green', lw=0.6, linestyle='--', alpha=0.6)
        plt.tight_layout()
        fig_bc.savefig(EXT.fig_path(period, 'phase6_bias_correction.png'), dpi=150)
        plt.close(fig_bc)

    log('  Phase 6 done')


# ══════════════════════════════════════════════════════════════════════════════
# PERIOD RUNNER
# ══════════════════════════════════════════════════════════════════════════════
def run_period(start: str, end: str, label: str,
               dry_run: bool = False,
               phases: set | None = None):
    """
    Run analysis phases for one time period.
    phases: set of ints (1-10). If None, runs all phases.
    """
    log(f'\n{"="*58}')
    log(f'  PERIOD: {label}  ({start}  ->  {end})')
    if phases:
        log(f'  PHASES: {sorted(phases)}')
    log(f'{"="*58}')

    _ = EXT.results_dir(label)   # create output dirs

    if dry_run:
        ao = EXT.discover_aorc(start, end)
        nl = EXT.discover_nldas(start, end)
        log(f'[DRY-RUN] AORC={len(ao)} | NLDAS={len(nl)} | results->{EXT.results_dir(label)}')
        return

    def _should(n): return phases is None or n in phases

    t0 = time.time()

    # Phases 1-6 require the scalar time-series DataFrame
    scalar_phases = [
        (1, phase1_climatology,       'climatology'),
        (2, phase2_bias,              'bias'),
        (3, phase3_et0,               'et0'),
        (4, phase4_extremes,          'extremes'),
        (5, phase5_circular_seasonal, 'circular_seasonal'),
        (6, phase6_trends_biascorr,   'trends_biascorr'),
    ]
    # Phases 9 and 10 also use the scalar df — include them in the load decision
    need_scalar = any(_should(n) for n, *_ in scalar_phases) or _should(9) or _should(10)

    df = pd.DataFrame()
    if need_scalar:
        # ── DataFrame cache ──────────────────────────────────────────────────
        # Cache the loaded DataFrame as parquet so individual --phases runs
        # don't have to re-read 7,300 NetCDF files every time.
        cache_path = os.path.join(EXT.results_dir(label), 'df_cache.parquet')
        rebuild    = getattr(run_period, '_rebuild_cache', False)

        if not rebuild and os.path.exists(cache_path):
            log(f'  Loading DataFrame from cache: {cache_path}')
            df = pd.read_parquet(cache_path)
            log(f'  Cache loaded: {len(df)} rows, {len(df.columns)} columns')
        else:
            if rebuild:
                log('  --rebuild-cache: re-loading from NetCDF files ...')
            df = load_period(EXT.AORC_DIR, EXT.NLDAS_DIR, start, end,
                             EXT.AORC_PATTERN, EXT.NLDAS_PATTERN)
            if not df.empty:
                df.to_parquet(cache_path)
                log(f'  DataFrame cached to {cache_path}')
        if df.empty:
            log('No scalar data for this period — skipping Phases 1-6', 'WARN')

    for n, phase_fn, name in scalar_phases:
        if not _should(n): continue
        if df.empty: continue
        try:
            phase_fn(df.copy(), label)
        except Exception:
            log(f'  PHASE {n} ({name}) failed:\n{traceback.format_exc()}', 'ERROR')

    # Phases 7-10 operate on raw spatial files (independent of df)
    if _should(7):
        try: phase7_spatial_coherence(start, end, label)
        except Exception: log(f'  PHASE 7 (spatial) failed:\n{traceback.format_exc()}', 'ERROR')

    if _should(8):
        try: phase8_scale_sensitivity(start, end, label)
        except Exception: log(f'  PHASE 8 (scale) failed:\n{traceback.format_exc()}', 'ERROR')

    if _should(9):
        try: phase9_intermittency(df.copy() if not df.empty else pd.DataFrame(), label)
        except Exception: log(f'  PHASE 9 (intermittency) failed:\n{traceback.format_exc()}', 'ERROR')

    if _should(10):
        try: phase10_spectral(df.copy() if not df.empty else pd.DataFrame(), label)
        except Exception: log(f'  PHASE 10 (spectral) failed:\n{traceback.format_exc()}', 'ERROR')

    elapsed = time.time() - t0
    log(f'Period {label} done in {elapsed/60:.1f} min')





# ══════════════════════════════════════════════════════════════════════════════
# PERIOD DEFINITIONS
# ══════════════════════════════════════════════════════════════════════════════
PERIODS = {
    'full'      : ('2001-01-01', '2020-12-31', 'full_2001_2020'),
    'decade1'   : ('2001-01-01', '2010-12-31', 'decade_2001_2010'),
    'decade2'   : ('2011-01-01', '2020-12-31', 'decade_2011_2020'),
}


def annual_periods(year_start: int, year_end: int):
    return [(f'{y}-01-01', f'{y}-12-31', f'annual/{y}') for y in range(year_start, year_end+1)]


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 7 — Spatial Coherence Maps
# ══════════════════════════════════════════════════════════════════════════════
def phase7_spatial_coherence(start: str, end: str, period: str):
    """
    Build climatological mean fields for each variable, remap AORC to the
    NLDAS-3 grid, then compute pixel-level bias / r / RMSE maps.
    Note: title labels clearly state 'AORC vs NLDAS-3 (both 0.01° / 1km)'
    so the resolution context is transparent.
    """
    log('Phase 7: Spatial Coherence Maps (regridded)')

    try:
        from pipeline.regrid import regrid_aorc_to_nldas, spatial_bias_map
        from pipeline.loaders import load_spatial_grid, AORC_VARS, NLDAS_VARS
        import glob as _glob
    except ImportError as e:
        log(f'  Regrid module not available: {e}', 'WARN'); return

    aorc_files  = sorted(_glob.glob(os.path.join(EXT.AORC_DIR,  EXT.AORC_PATTERN)))
    nldas_files = sorted(_glob.glob(os.path.join(EXT.NLDAS_DIR, EXT.NLDAS_PATTERN)))

    if not aorc_files or not nldas_files:
        log('  No files available for spatial coherence', 'WARN'); return

    # Build monthly-mean climatological grids (~12 snapshots, one per month)
    # rather than loading all daily files — keeps memory manageable
    spatial_vars = ['precip', 'temp', 'shortwave']   # key variables for maps
    for var in spatial_vars:
        stacks_aorc = {}; stacks_nldas = {}
        
        aorc_target_shape = None
        a_lats, a_lons = None, None
        for fp in aorc_files[:730]:   # cap at 2 years of files for prototype
            from re import search as _re_search
            m = _re_search(r'aorc_(\d{8})_south_states', os.path.basename(fp))
            if not m: continue
            date = pd.to_datetime(m.group(1), format='%Y%m%d')
            if not (pd.to_datetime(start) <= date <= pd.to_datetime(end)): continue
            
            a_lats_tmp, a_lons_tmp, a_data = load_spatial_grid(fp, var, is_nldas=False)
            if a_data is None: continue
            
            if aorc_target_shape is None:
                aorc_target_shape = a_data.shape
                a_lats, a_lons = a_lats_tmp, a_lons_tmp
                
            if a_data.shape != aorc_target_shape:
                continue
                
            month = date.month
            stacks_aorc.setdefault(month, []).append(a_data)

        import re as _re_mod
        nldas_target_shape = None
        n_lats, n_lons = None, None
        for fp in nldas_files[:730]:
            m = _re_mod.search(r'(\d{8})_southern', os.path.basename(fp))
            if not m: continue
            date = pd.to_datetime(m.group(1), format='%Y%m%d')
            if not (pd.to_datetime(start) <= date <= pd.to_datetime(end)): continue
            
            n_lats_tmp, n_lons_tmp, n_data = load_spatial_grid(fp, var, is_nldas=True)
            if n_data is None: continue
            
            if nldas_target_shape is None:
                nldas_target_shape = n_data.shape
                n_lats, n_lons = n_lats_tmp, n_lons_tmp
                
            if n_data.shape != nldas_target_shape:
                continue
                
            month = date.month
            stacks_nldas.setdefault(month, []).append(n_data)

        if not stacks_aorc or not stacks_nldas: continue

        def _safe_monthly_mean(stacks_dict):
            """Stack monthly arrays. (Shape validation is now handled during load)"""
            monthly_means = []
            for v in stacks_dict.values():
                if v:
                    monthly_means.append(np.nanmean(np.stack(v, axis=0), axis=0))
            if not monthly_means:
                return None
            return np.nanmean(np.stack(monthly_means, axis=0), axis=0)

        # Annual-mean field for each dataset
        aorc_annual  = _safe_monthly_mean(stacks_aorc)
        nldas_annual = _safe_monthly_mean(stacks_nldas)
        if aorc_annual is None or nldas_annual is None: continue

        # Remap AORC → NLDAS grid
        _, n_lons_arr, n_lats_arr = n_lons, n_lons, n_lats
        a_lats_first = list(stacks_aorc.values())[0][0].shape
        a_lats_coord, a_lons_coord = (
            load_spatial_grid(aorc_files[0], var, is_nldas=False)[:2]
        )
        if a_lats_coord is None: continue

        tgt_lats, tgt_lons, aorc_regrid = regrid_aorc_to_nldas(
            a_lats_coord, a_lons_coord, aorc_annual)

        # Interpolate NLDAS to match target lats/lons
        from scipy.interpolate import RegularGridInterpolator as _RGI
        if n_lats[0] > n_lats[-1]:
            n_lats_s = n_lats[::-1]; nldas_annual = nldas_annual[::-1]
        else:
            n_lats_s = n_lats
        nldas_interp_fn = _RGI((n_lats_s, n_lons), nldas_annual,
                                method='linear', bounds_error=False, fill_value=np.nan)
        tgt_lon_g, tgt_lat_g = np.meshgrid(tgt_lons, tgt_lats)
        pts = np.column_stack([tgt_lat_g.ravel(), tgt_lon_g.ravel()])
        nldas_annual_regrid = nldas_interp_fn(pts).reshape(len(tgt_lats), len(tgt_lons))

        bias_field = aorc_regrid - nldas_annual_regrid

        # ── Plot ────────────────────────────────────────────────────────────
        fig, axes = plt.subplots(1, 3, figsize=(18, 6))
        lon_g, lat_g = np.meshgrid(tgt_lons, tgt_lats)
        vabs = np.nanpercentile(np.abs(bias_field[np.isfinite(bias_field)]), 95) if np.any(np.isfinite(bias_field)) else 1.0

        # Try to load state boundaries for overlay
        try:
            import cartopy.crs as ccrs
            import cartopy.feature as cfeature
            _has_cartopy = True
        except ImportError:
            _has_cartopy = False

        for ax, data, title, cmap in [
            (axes[0], aorc_regrid,         f'AORC — {var} mean',        'viridis'),
            (axes[1], nldas_annual_regrid,  f'NLDAS — {var} mean',       'viridis'),
            (axes[2], bias_field,           f'Bias (AORC − NLDAS)\n{var}', 'RdBu_r'),
        ]:
            fin = data[np.isfinite(data)]
            vmin, vmax = ((-vabs, vabs) if 'Bias' in title
                          else (float(np.nanmin(fin)), float(np.nanmax(fin))) if fin.size else (0, 1))
            im = ax.pcolormesh(lon_g, lat_g, data, cmap=cmap,
                               vmin=vmin, vmax=vmax, shading='auto')
            plt.colorbar(im, ax=ax, shrink=0.7, pad=0.02)
            # removed set_title
            ax.set_xlabel('Lon'); ax.set_ylabel('Lat')
            # Draw state borders from a simple GeoJSON if available
            try:
                import json
                states_path = os.path.join(os.path.dirname(__file__), '..', 'data', 'raw', 'basins', 'us_states_simple.geojson')
                if os.path.exists(states_path):
                    with open(states_path) as _f:
                        _gj = json.load(_f)
                    for feat in _gj['features']:
                        geom = feat['geometry']
                        coords_list = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
                        for poly in coords_list:
                            for ring in poly:
                                xs = [c[0] for c in ring]
                                ys = [c[1] for c in ring]
                                ax.plot(xs, ys, 'k-', lw=0.3, alpha=0.5)
            except Exception:
                pass
            ax.set_xlim(tgt_lons.min(), tgt_lons.max())
            ax.set_ylim(tgt_lats.min(), tgt_lats.max())

        plt.tight_layout()
        fig.savefig(EXT.fig_path(period, f'phase7_spatial_coherence_{var}.png'), dpi=150)
        plt.close(fig)

    log('  Phase 7 done')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 8 — Scale-Sensitivity Analysis
# ══════════════════════════════════════════════════════════════════════════════
def phase8_scale_sensitivity(start: str, end: str, period: str):
    """
    Run bias metrics (RMSE, r, PBias) at 3 spatial scales:
      Southern US (full domain)
      Louisiana (state clip)
    Shows how agreement between NLDAS and AORC varies with spatial aggregation.
    """
    log('Phase 8: Scale-Sensitivity Analysis')
    try:
        from pipeline.domains import load_period_by_domain
    except ImportError as e:
        log(f'  domains module not available: {e}', 'WARN'); return

    domains = ['southern', 'louisiana']
    try:
        domain_dfs = load_period_by_domain(
            EXT.AORC_DIR, EXT.NLDAS_DIR, start, end,
            domains=domains,
            aorc_pattern=EXT.AORC_PATTERN,
            nldas_pattern=EXT.NLDAS_PATTERN,
        )
    except Exception as e:
        log(f'  domain load failed: {e}', 'WARN'); return

    scale_rows = []
    for dom, df in domain_dfs.items():
        if df.empty: continue
        for var in ['precip', 'temp', 'shortwave']:
            ca, cn = f'{var}_aorc', f'{var}_nldas'
            if ca not in df or cn not in df: continue
            both = df[[ca, cn]].dropna()
            if len(both) < 10: continue
            m = ST.bias_metrics(both[ca].values, both[cn].values)
            # Normalise RMSE by AORC mean so it's comparable across domains
            aorc_mean = float(np.nanmean(both[ca].values))
            m['rmse_norm'] = m['rmse'] / aorc_mean if aorc_mean != 0 else np.nan
            scale_rows.append(dict(domain=dom, variable=var, **m))

    if scale_rows:
        res = pd.DataFrame(scale_rows).round(4)
        res.to_csv(EXT.tbl_path(period, 'scale_sensitivity.csv'), index=False)

        # Figure: normalised RMSE and Pearson r by domain × variable
        fig, axes = plt.subplots(1, 2, figsize=(12, 5))
        for ax, metric, ylabel in [
            (axes[0], 'rmse_norm', 'RMSE / domain mean (normalised)'),
            (axes[1], 'r',         'Pearson r'),
        ]:
            for dom, color, marker in [
                ('southern',  'steelblue', 'o'),
                ('louisiana', 'tomato',    's'),
            ]:
                sub = res[res['domain'] == dom]
                if sub.empty: continue
                ax.plot(sub['variable'], sub[metric], marker=marker,
                        color=color, lw=1.5, markersize=8, label=dom.capitalize())
            ax.set_xlabel('Variable')
            ax.set_ylabel(ylabel)
            ax.legend(fontsize=8)
            ax.grid(axis='y', alpha=0.4)
        plt.tight_layout()
        fig.savefig(EXT.fig_path(period, 'phase8_scale_sensitivity.png'), dpi=150)
        plt.close(fig)

    log(f'  Phase 8 done ({len(scale_rows)} domain×variable combinations)')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 9 — Intermittency Analysis
# ══════════════════════════════════════════════════════════════════════════════
def phase9_intermittency(df: pd.DataFrame, period: str):
    """
    Precipitation intermittency: wet/dry day frequency, spell lengths,
    intensity distribution. The statistics most sensitive to resolution
    differences between NLDAS-3 (1km) and AORC (1km).
    """
    log('Phase 9: Intermittency Analysis')
    from pipeline.spectral import (
        compare_intermittency, seasonal_intermittency
    )

    if 'precip_aorc' not in df or 'precip_nldas' not in df:
        log('  No precip columns — skipping', 'WARN'); return

    # Overall comparison table
    comp = compare_intermittency(df['precip_aorc'], df['precip_nldas'])
    if not comp.empty:
        comp.to_csv(EXT.tbl_path(period, 'intermittency_comparison.csv'), index=False)

    # Seasonal breakdown
    for ds, col in [('AORC', 'precip_aorc'), ('NLDAS', 'precip_nldas')]:
        if col not in df: continue
        seas = seasonal_intermittency(df[col])
        if not seas.empty:
            seas.to_csv(EXT.tbl_path(period, f'intermittency_seasonal_{ds.lower()}.csv'))

    # ── Figure ────────────────────────────────────────────────────────────────
    from pipeline.spectral import WET_THRESHOLD_MM
    fig, axes = plt.subplots(2, 3, figsize=(16, 10))

    for ds, col, color in [('AORC','precip_aorc','steelblue'),
                           ('NLDAS','precip_nldas','tomato')]:
        if col not in df: continue
        ser = df[col].dropna()
        wet = ser >= WET_THRESHOLD_MM

        # Wet/dry fraction bar
        ax = axes[0, 0]
        offset = -0.2 if ds == 'AORC' else 0.2
        ax.bar([1 + offset, 2 + offset],
               [wet.mean(), (~wet).mean()],
               0.35, color=color, alpha=0.85, label=ds)
        ax.set_xticks([1, 2])
        ax.set_xticklabels(['Wet-day\nfraction', 'Dry-day\nfraction'])
        ax.legend(fontsize=8)

        # Rainfall intensity PDF (wet days only)
        ax2 = axes[0, 1]
        wet_vals = ser[wet].values
        if wet_vals.size > 10:
            kde = gaussian_kde(wet_vals, bw_method='scott')
            x   = np.linspace(0, np.percentile(wet_vals, 99), 300)
            ax2.fill_between(x, kde(x), alpha=0.25, color=color)
            ax2.plot(x, kde(x), color=color, lw=1.5, label=f'{ds} KDE')
        ax2.set_xlabel('mm/day')
        ax2.legend(fontsize=8)

        # Dry-spell length CDF
        from pipeline.spectral import _spell_lengths
        ax3 = axes[0, 2]
        dry_spells = _spell_lengths((~wet).values)
        sorted_ds  = np.sort(dry_spells)
        cdf_y = np.arange(1, len(sorted_ds) + 1) / len(sorted_ds)
        ax3.plot(sorted_ds, cdf_y, color=color, lw=1.5, label=ds)
        ax3.set_xlabel('Consecutive dry days')
        ax3.set_ylabel('CDF')
        ax3.legend(fontsize=8)

        # Seasonal wet-day fraction: monthly
        ax4 = axes[1, 0]
        monthly_wet = wet.resample('ME').mean()
        clim_wet = monthly_wet.groupby(monthly_wet.index.month).mean()
        ax4.bar(np.arange(1, 13) + (-0.2 if ds=='AORC' else 0.2),
                clim_wet.reindex(range(1, 13)).fillna(0),
                0.35, color=color, alpha=0.85, label=ds)
        ax4.set_xticks(range(1, 13))
        ax4.set_xticklabels(['J','F','M','A','M','J','J','A','S','O','N','D'], fontsize=7)
        ax4.set_ylabel('Wet-day fraction')
        ax4.legend(fontsize=8)

        # Wet-spell length CDF
        ax5 = axes[1, 1]
        wet_spells = _spell_lengths(wet.values)
        sorted_ws  = np.sort(wet_spells)
        cdf_w = np.arange(1, len(sorted_ws) + 1) / len(sorted_ws)
        ax5.plot(sorted_ws, cdf_w, color=color, lw=1.5, label=ds)
        ax5.set_xlabel('Consecutive wet days')
        ax5.set_ylabel('CDF')
        ax5.legend(fontsize=8)

    # Bias table as text panel
    ax6 = axes[1, 2]
    ax6.axis('off')
    if not comp.empty:
        subset = comp[comp['metric'].isin([
            'wet_day_frac', 'wet_mean_mm', 'dry_spell_mean',
            'P90_intensity_mm', 'frac_intense'])].copy()
        cell_text = [[str(r['metric']),
                      f"{r['aorc']:.3f}", f"{r['nldas']:.3f}",
                      f"{r['pct_diff']:.1f}%"]
                     for _, r in subset.iterrows()]
        ax6.table(cellText=cell_text,
                  colLabels=['Metric', 'AORC', 'NLDAS', '% Diff'],
                  loc='center', cellLoc='center')
        ax6.set_ylabel('Metric', fontsize=7)

    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase9_intermittency.png'), dpi=150)
    plt.close(fig)
    log('  Phase 9 done')


# ══════════════════════════════════════════════════════════════════════════════
# PHASE 10 — Spectral Analysis
# ══════════════════════════════════════════════════════════════════════════════
def phase10_spectral(df: pd.DataFrame, period: str):
    """
    FFT power spectra of all variables at monthly resolution.
    Compares AORC vs NLDAS on: dominant period, annual/semi-annual energy,
    and spectral ratio at each frequency.
    """
    log('Phase 10: Spectral Analysis')
    from pipeline.spectral import power_spectrum, compare_spectra, spectral_peaks

    spec_rows = []
    n_vars = len(ALL_VARS)
    fig, axes = plt.subplots(3, 3, figsize=(16, 12))

    _VAR_UNITS = {
        'precip': 'mm/day', 'temp': 'K', 'shortwave': 'W/m²',
        'longwave': 'W/m²', 'pressure': 'Pa',
        'specific_humidity': 'kg/kg', 'wind_2m': 'm/s',
    }

    for idx, var in enumerate(ALL_VARS):
        ca, cn = f'{var}_aorc', f'{var}_nldas'
        ax = axes.flat[idx]

        has_data = False
        for ds, col, color in [('AORC', ca, 'steelblue'), ('NLDAS', cn, 'tomato')]:
            if col not in df: continue
            monthly = df[col].resample('ME').mean().dropna()
            if len(monthly) < 12: continue
            spec = power_spectrum(monthly)
            if spec.empty: continue
            finite = spec[np.isfinite(spec['period_months']) &
                          (spec['period_months'] < 100) &
                          (spec['power'] > 0)]
            if finite.empty: continue
            has_data = True
            ax.semilogy(finite['period_months'], finite['power'],
                        color=color, lw=1.5, label=ds, alpha=0.85)
            # Save peaks
            peaks = spectral_peaks(spec, top_n=3)
            for _, pk in peaks.iterrows():
                spec_rows.append(dict(variable=var, dataset=ds,
                                      period_months=pk['period_months'],
                                      power=pk['power'],
                                      relative_power=pk['relative_power']))

        if has_data:
            # Mark annual and semi-annual AFTER data is plotted so ylim is set
            for p_mark in [3, 6, 12]:
                ax.axvline(p_mark, color='k', lw=0.6, linestyle=':', alpha=0.5)
            ylim = ax.get_ylim()
            for p_mark, label_m in [(3, '3mo'), (6, '6mo'), (12, '1yr')]:
                ax.text(p_mark, ylim[1], label_m, fontsize=6,
                        ha='center', va='bottom', color='k')

        units = _VAR_UNITS.get(var, '')
        # removed set_title', fontsize=8)
        ax.set_xlabel('Period (months)', fontsize=7)
        ax.set_ylabel('Power', fontsize=7)
        ax.legend(fontsize=7)

    for ax in axes.flat[n_vars:]: ax.set_visible(False)
    # suptitle removed — panel titles are self-describing
    plt.tight_layout()
    fig.savefig(EXT.fig_path(period, 'phase10_spectra.png'), dpi=150)
    plt.close(fig)

    if spec_rows:
        pd.DataFrame(spec_rows).round(6).to_csv(
            EXT.tbl_path(period, 'spectral_peaks.csv'), index=False)

    # Spectral ratio figure (NLDAS/AORC power at each frequency)
    ratio_rows = []
    for var in ['precip', 'temp', 'shortwave']:
        ca, cn = f'{var}_aorc', f'{var}_nldas'
        if ca not in df or cn not in df: continue
        result = compare_spectra(
            df[ca].resample('ME').mean().dropna(),
            df[cn].resample('ME').mean().dropna(),
        )
        if result and 'table' in result:
            result['table']['variable'] = var
            ratio_rows.append(result['table'])

    if ratio_rows:
        ratio_df = pd.concat(ratio_rows, ignore_index=True)
        ratio_df.to_csv(EXT.tbl_path(period, 'spectral_ratios.csv'), index=False)

        fig2, ax2 = plt.subplots(figsize=(12, 5))
        for var, color in [('precip','steelblue'),('temp','orange'),('shortwave','green')]:
            sub = ratio_df[(ratio_df['variable'] == var) &
                           np.isfinite(ratio_df['period_months']) &
                           (ratio_df['period_months'] < 60)]
            if sub.empty: continue
            ax2.plot(sub['period_months'], sub['spectral_ratio'],
                     color=color, lw=1.5, label=var)
        ax2.axhline(1.0, color='k', lw=0.8, linestyle='--')
        ax2.set_xlabel('Period (months)')
        ax2.set_ylabel('NLDAS / AORC power ratio')
        ax2.legend()
        # suptitle removed — panel titles are self-describing
        plt.tight_layout()
        fig2.savefig(EXT.fig_path(period, 'phase10_spectral_ratio.png'), dpi=150)
        plt.close(fig2)

    log('  Phase 10 done')


# ══════════════════════════════════════════════════════════════════════════════
# PERIOD DEFINITIONS
# ══════════════════════════════════════════════════════════════════════════════
PERIODS = {
    'full'      : ('2001-01-01', '2020-12-31', 'full_2001_2020'),
    'decade1'   : ('2001-01-01', '2010-12-31', 'decade_2001_2010'),
    'decade2'   : ('2011-01-01', '2020-12-31', 'decade_2011_2020'),
}


def annual_periods(year_start: int, year_end: int):
    return [(f'{y}-01-01', f'{y}-12-31', f'annual/{y}') for y in range(year_start, year_end+1)]



# ══════════════════════════════════════════════════════════════════════════════
# ENTRY POINT
# ══════════════════════════════════════════════════════════════════════════════
if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='HydroSuiteAnalysis Pipeline')
    grp = parser.add_mutually_exclusive_group()
    grp.add_argument('--all',     action='store_true',
                     help='Run everything: full + both decades + annual 2001-2020')
    grp.add_argument('--full',    action='store_true',
                     help='Run full 2001-2020 period')
    grp.add_argument('--decades', action='store_true',
                     help='Run both decades: 2001-2010 and 2011-2020')
    grp.add_argument('--decade',  type=int, choices=[1, 2],
                     help='Run one decade: 1=2001-2010, 2=2011-2020')
    grp.add_argument('--year',    type=int,
                     help='Run a single year (e.g. --year 2005)')
    grp.add_argument('--years',   type=str,
                     help='Run annual for a range (e.g. --years 2001-2010)')
    parser.add_argument('--rebuild-cache', action='store_true',
                        help='Force re-load from NetCDF files, ignoring any saved df_cache.parquet')
    parser.add_argument('--dry-run', action='store_true',
                        help='Check paths/file counts without running analysis')
    parser.add_argument('--phases', type=str, default=None,
                        help='Phases to run, e.g. --phases 7 or --phases 7,8 (default: all 1-10)')
    args = parser.parse_args()

    # Wire --rebuild-cache into run_period via a flag attribute
    run_period._rebuild_cache = args.rebuild_cache

    # Parse phase filter
    phase_filter = None
    if args.phases:
        phase_filter = set(int(p.strip()) for p in args.phases.replace(',', ' ').split())
        log(f'Phase filter active: {sorted(phase_filter)}')

    wall = time.time()
    log(f'HydroSuiteAnalysis Pipeline — {datetime.now().strftime("%Y-%m-%d %H:%M")}')
    log(f'Results root: {EXT.RESULTS_ROOT}')

    to_run = []   # list of (start, end, label)

    if args.all:
        to_run.append(PERIODS['full'])
        to_run.append(PERIODS['decade1'])
        to_run.append(PERIODS['decade2'])
        to_run.extend(annual_periods(2001, 2020))

    elif args.full:
        to_run.append(PERIODS['full'])

    elif args.decades:
        to_run.append(PERIODS['decade1'])
        to_run.append(PERIODS['decade2'])

    elif args.decade == 1:
        to_run.append(PERIODS['decade1'])

    elif args.decade == 2:
        to_run.append(PERIODS['decade2'])

    elif args.year:
        yr = args.year
        to_run.append((f'{yr}-01-01', f'{yr}-12-31', f'annual/{yr}'))

    elif args.years:
        # parse '2001-2010' or '2005'
        parts = args.years.split('-')
        if len(parts) == 2:
            to_run.extend(annual_periods(int(parts[0]), int(parts[1])))
        else:
            yr = int(parts[0])
            to_run.append((f'{yr}-01-01', f'{yr}-12-31', f'annual/{yr}'))

    else:
        # Default: run everything
        log('No period flag specified — running --all')
        to_run.append(PERIODS['full'])
        to_run.append(PERIODS['decade1'])
        to_run.append(PERIODS['decade2'])
        to_run.extend(annual_periods(2001, 2020))

    for start, end, label in to_run:
        run_period(start, end, label, dry_run=args.dry_run, phases=phase_filter)

    h, rem = divmod(int(time.time()-wall), 3600)
    m, s   = divmod(rem, 60)
    log(f'\nAll done. Wall time: {h}h {m}m {s}s')
