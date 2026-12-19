#!/usr/bin/env python3
"""
hydro-groundwater-analysis/run.py

Groundwater analyses on water-level series (one well: date,<value>; many
wells: site,date,<value>). Levels given as depth below land surface (a value
column whose name contains "depth", or orientation=depth) are inverted to
heads, so that rising values always mean rising water.

  analysis=signatures         Heudorfer et al. (2019) indices (pastas)
  analysis=statistics         water-year statistics; percentile of the latest
                              reading among readings of the same month
  analysis=sgi                Standardized Groundwater Index (Bloomfield and
                              Marchant 2013): normal scores per calendar month
  analysis=wtf_recharge       water-table-fluctuation recharge with a master
                              recession curve (Heppner and Nimmo 2005)
  analysis=barometric         barometric efficiency (regression of first
                              differences) and response function (Rasmussen
                              and Crawford 1997); corrected levels
  analysis=aquifer_test       Theis or Cooper-Jacob fit of drawdown
  analysis=stream_depletion   Glover-Balmer or Hunt (1999) depletion fraction
  analysis=well_trends        Mann-Kendall and Sen slope per well on water-year
                              means, Benjamini-Hochberg false discovery rate

Env vars (SKILL_PARAM_*): ANALYSIS, FILE, VALUE_COL, DATE_COL (date),
ORIENTATION (head | depth), UNITS (ft | m; default from the column suffix),
YEAR_START_MONTH (10), SPECIFIC_YIELD, MIN_RISE (0; rises below it are noise), PRESSURE (file), PRESSURE_COL,
PRESSURE_UNITS (kPa | hPa | mbar | inHg | m_water), MAX_LAG_HOURS (24),
PUMPING_RATE (m3/day), DISTANCE (m), METHOD, TIME_COL, TIME_UNIT (minutes |
hours | days), TRANSMISSIVITY (m2/day), STORATIVITY, DAYS (365),
STREAMBED_CONDUCTANCE (m/day), AQUIFER (file of aquifer-test parameters),
SITES (file of wells), MIN_YEARS (10), ALPHA (0.05), OUTPUT_DIR.
"""
import json
import math
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
from hydroclaw import value_columns  # noqa: E402

FT = 0.3048
PRESSURE_TO_M = {'kpa': 1 / 9.80665, 'hpa': 0.1 / 9.80665, 'mbar': 0.1 / 9.80665, 'inhg': 3.386389 / 9.80665, 'm_water': 1.0}
CLASSES = [(10, 'much_below_normal'), (24, 'below_normal'), (75, 'normal'), (90, 'above_normal'), (100, 'much_above_normal')]


def emit(obj):
    print(json.dumps(obj, default=str), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def param(name, default=''):
    return os.environ.get(f'SKILL_PARAM_{name}', default).strip()


def num(name, default=None, required=False):
    raw = param(name)
    if not raw:
        if required:
            fail(f"{name.lower()} is required")
        return default
    try:
        return float(raw)
    except ValueError:
        fail(f"{name.lower()} must be a number, got {raw}")


try:
    import numpy as np
    import pandas as pd
    from scipy import stats, special, optimize
except ImportError as e:
    fail(f"Missing package ({e.name}); it installs into HydroClaw's Python env on first use")


# ---------------------------------------------------------------- input

def read_levels(path_param='FILE'):
    path = Path(param(path_param))
    if not path.is_file():
        fail(f"File not found: {path}")
    df = pd.read_csv(path)
    date_col = param('DATE_COL', 'date')
    if date_col not in df.columns:
        fail(f"Date column '{date_col}' not in {list(df.columns)}")
    value_col = param('VALUE_COL')
    if not value_col:
        numeric = value_columns([c for c in df.columns if c not in (date_col, 'site') and pd.api.types.is_numeric_dtype(df[c])], df)
        if len(numeric) != 1:
            fail(f"Pass value_col: numeric columns are {numeric}")
        value_col = numeric[0]
    elif value_col not in df.columns:
        fail(f"value_col '{value_col}' not in {list(df.columns)}")
    df[date_col] = pd.to_datetime(df[date_col], errors='coerce')
    df = df.dropna(subset=[date_col, value_col]).rename(columns={date_col: 'date', value_col: 'value'})
    if 'site' not in df.columns:
        df['site'] = path.stem
    orientation = param('ORIENTATION') or ('depth' if 'depth' in value_col.lower() else 'head')
    units = param('UNITS') or ('ft' if value_col.lower().endswith('_ft') else 'm')
    df['head'] = -df['value'] if orientation == 'depth' else df['value']
    return df.sort_values(['site', 'date']), value_col, orientation, units, path


def water_year(dates, start_month):
    return dates.dt.year + (dates.dt.month >= start_month).astype(int) if start_month != 1 else dates.dt.year


def out_dir():
    d = Path(param('OUTPUT_DIR', 'Analysis/outputs'))
    d.mkdir(parents=True, exist_ok=True)
    return d


def classify(pct):
    return next(label for bound, label in CLASSES if pct <= bound)


# ---------------------------------------------------------------- analyses

def signatures():
    df, vcol, orient, units, path = read_levels()
    try:
        import pastas as ps
    except ImportError:
        fail("pastas is required for signatures; it installs into HydroClaw's Python env on first use")
    rows = {}
    for site, g in df.groupby('site'):
        s = g.set_index('date')['head'].groupby(level=0).mean().asfreq('D').interpolate(limit=31).dropna()
        if len(s) < 365:
            emit({"type": "progress", "message": f"{site}: fewer than 365 daily values; skipped"})
            continue
        rows[site] = ps.stats.signatures.summary(s)
    if not rows:
        fail("No well has a year of (daily or interpolated) levels for signatures")
    table = pd.DataFrame(rows)
    table.index.name = 'signature'
    out = out_dir() / f"{path.stem}_signatures.csv"
    table.to_csv(out)
    return {"output_file": str(out), "n_wells": len(rows), "signatures": list(table.index),
            "orientation": orient, "method": "Heudorfer et al. (2019) indices, pastas.stats.signatures"}


def statistics():
    df, vcol, orient, units, path = read_levels()
    start_month = int(num('YEAR_START_MONTH', 10))
    df['water_year'] = water_year(df['date'], start_month)
    annual = []
    summary = []
    for site, g in df.groupby('site'):
        for wy, y in g.groupby('water_year'):
            hi, lo = y.loc[y['head'].idxmax()], y.loc[y['head'].idxmin()]
            annual.append({'site': site, 'water_year': int(wy), 'n': len(y), f'mean_{vcol}': y['value'].mean(),
                           f'min_{vcol}': y['value'].min(), f'max_{vcol}': y['value'].max(),
                           f'range_{units}': y['value'].max() - y['value'].min(),
                           'date_highest_level': hi['date'].date(), 'date_lowest_level': lo['date'].date()})
        last = g.iloc[-1]
        ref = g[(g['date'].dt.month == last['date'].month) & (g['date'].dt.year != last['date'].year)]['head']
        row = {'site': site, 'latest_date': last['date'].date(), f'latest_{vcol}': last['value'], 'n_readings': len(g),
               'first': g['date'].iloc[0].date(), 'last': last['date'].date(), 'n_same_month': len(ref)}
        if len(ref) >= 5:
            pct = 100.0 * (ref <= last['head']).sum() / (len(ref) + 1)
            row.update(percentile=round(pct, 1), status=classify(pct), record_low=bool(last['head'] < ref.min()))
        summary.append(row)
    d = out_dir()
    out = d / f"{path.stem}_annual_stats.csv"
    pd.DataFrame(annual).to_csv(out, index=False)
    out2 = d / f"{path.stem}_level_summary.csv"
    pd.DataFrame(summary).to_csv(out2, index=False)
    return {"output_file": str(out), "summary_file": str(out2), "n_wells": len(summary), "orientation": orient,
            "water_year_start_month": start_month, "summary": summary[:20],
            "method": "water-year statistics; Weibull percentile of the latest reading among readings of the same month"}


def sgi():
    df, vcol, orient, units, path = read_levels()
    out_rows = []
    for site, g in df.groupby('site'):
        m = g.set_index('date')['head'].resample('MS').mean().dropna()
        if len(m) < 24:
            emit({"type": "progress", "message": f"{site}: fewer than 24 months; skipped"})
            continue
        z = pd.Series(index=m.index, dtype=float)
        for month, x in m.groupby(m.index.month):
            ranks = x.rank(method='average')
            z.loc[x.index] = stats.norm.ppf(ranks / (len(x) + 1))
        out_rows.append(pd.DataFrame({'site': site, 'date': m.index.date, 'sgi': z.round(4).values}))
    if not out_rows:
        fail("No well has 24 or more monthly means")
    res = pd.concat(out_rows)
    out = out_dir() / f"{path.stem}_sgi.csv"
    (res.drop(columns='site') if res['site'].nunique() == 1 else res).to_csv(out, index=False)
    latest = res.groupby('site').tail(1)
    return {"output_file": str(out), "n_wells": int(res['site'].nunique()), "n_months": len(res), "orientation": orient,
            "latest": latest.to_dict('records')[:20], "share_below_minus1": round(float((res['sgi'] < -1).mean()), 3),
            "method": "normal scores of monthly mean heads per calendar month, Weibull ranks r/(n+1)"}


def wtf_recharge():
    df, vcol, orient, units, path = read_levels()
    sy = num('SPECIFIC_YIELD', required=True)
    min_rise = num('MIN_RISE', 0.0)
    start_month = int(num('YEAR_START_MONTH', 10))
    to_mm = 304.8 if units == 'ft' else 1000.0
    rows, curves = [], []
    for site, g in df.groupby('site'):
        h = g.set_index('date')['head'].groupby(level=0).mean().asfreq('D')
        dh = h.shift(-1) - h
        falling = pd.DataFrame({'h': h, 'dh': dh}).dropna()
        falling = falling[falling['dh'] < 0]
        if len(falling) < 30:
            emit({"type": "progress", "message": f"{site}: fewer than 30 declining days; skipped"})
            continue
        bins = pd.qcut(falling['h'], q=min(10, falling['h'].nunique()), duplicates='drop')
        means = falling.groupby(bins, observed=True).agg(h=('h', 'mean'), dh=('dh', 'mean'))
        b, a = np.polyfit(means['h'], means['dh'], 1)
        pred = a + b * h
        # Daily rises smaller than min_rise (series units) are measurement noise, not recharge.
        rise = (dh - pred).where(dh > min_rise).clip(lower=0)
        daily = (sy * rise * to_mm).rename('recharge_mm').to_frame()
        daily['observed'] = dh.notna()
        daily['water_year'] = water_year(pd.Series(daily.index, index=daily.index), start_month)
        for wy, y in daily.groupby('water_year'):
            days = int(y['observed'].sum())
            rows.append({'site': site, 'water_year': int(wy), 'recharge_mm': round(float(y['recharge_mm'].sum()), 1),
                         'days_observed': days, 'complete': days >= 0.9 * len(y)})
        curves.append({'site': site, 'mrc_intercept': a, 'mrc_slope_per_day': b, 'n_declining_days': len(falling)})
    if not rows:
        fail("No well has enough daily levels for the water-table-fluctuation method")
    res = pd.DataFrame(rows)
    out = out_dir() / f"{path.stem}_wtf_recharge.csv"
    res.to_csv(out, index=False)
    full = res[res['complete']]
    return {"output_file": str(out), "specific_yield": sy, "min_rise": min_rise, "units": "mm per water year", "master_recession": curves,
            "mean_annual_recharge_mm": round(float(full['recharge_mm'].mean()), 1) if len(full) else None,
            "n_complete_years": int(len(full)),
            "method": "water-table fluctuation: Sy times rises above the master-recession prediction (Heppner and Nimmo 2005)"}


def barometric():
    df, vcol, orient, units, path = read_levels()
    if df['site'].nunique() > 1:
        fail("barometric efficiency takes one well")
    p_path = Path(param('PRESSURE'))
    if not p_path.is_file():
        fail(f"Pressure file not found: {p_path}")
    pdf = pd.read_csv(p_path)
    pcol = param('PRESSURE_COL') or next((c for c in pdf.columns if c != 'date' and pd.api.types.is_numeric_dtype(pdf[c])), None)
    if pcol not in pdf.columns:
        fail(f"pressure_col not found in {list(pdf.columns)}")
    punits = (param('PRESSURE_UNITS') or ('kpa' if 'kpa' in pcol.lower() else 'hpa')).lower()
    if punits not in PRESSURE_TO_M:
        fail(f"pressure_units must be one of {sorted(PRESSURE_TO_M)}")
    pdf['date'] = pd.to_datetime(pdf['date'], errors='coerce')
    p = pdf.dropna(subset=['date']).set_index('date')[pcol].resample('h').mean() * PRESSURE_TO_M[punits]
    scale = FT if units == 'ft' else 1.0
    h = df.set_index('date')['head'].resample('h').mean() * scale
    both = pd.DataFrame({'h': h, 'p': p}).interpolate(limit=3).dropna()
    if len(both) < 72:
        fail(f"Need 72 or more common hourly values of level and pressure, found {len(both)}")
    d = both.diff().dropna()
    # Regression of first differences: dh = -BE dp (heads fall when pressure rises in confined wells).
    A = np.column_stack([d['p'], np.ones(len(d))])
    coef, *_ = np.linalg.lstsq(A, d['h'], rcond=None)
    be = -coef[0]
    resid = d['h'] - A @ coef
    r2 = 1 - resid.var() / d['h'].var()
    max_lag = int(num('MAX_LAG_HOURS', 24))
    lagged = pd.concat({k: d['p'].shift(k) for k in range(max_lag + 1)}, axis=1).dropna()
    y = d['h'].loc[lagged.index]
    beta, *_ = np.linalg.lstsq(np.column_stack([lagged.values, np.ones(len(lagged))]), y.values, rcond=None)
    brf = -np.cumsum(beta[:-1])
    corrected = both['h'] + be * (both['p'] - both['p'].mean())
    outd = out_dir()
    out = outd / f"{path.stem}_barometric_corrected.csv"
    sign = -1 if orient == 'depth' else 1
    pd.DataFrame({'date': corrected.index, f'{vcol}_corrected_m': (sign * corrected).round(4)}).to_csv(out, index=False)
    out_brf = outd / f"{path.stem}_brf.csv"
    pd.DataFrame({'lag_hours': range(max_lag + 1), 'brf': brf.round(4)}).to_csv(out_brf, index=False)
    return {"output_file": str(out), "brf_file": str(out_brf), "barometric_efficiency": round(float(be), 3),
            "r2_differences": round(float(r2), 3), "brf_final": round(float(brf[-1]), 3), "n_hours": len(both),
            "pressure_units": punits, "method": "regression of first differences; distributed-lag barometric response function"}


def theis_drawdown(t, T, S, Q, r):
    u = r * r * S / (4.0 * T * t)
    return Q / (4 * math.pi * T) * special.exp1(u)


def aquifer_test():
    path = Path(param('FILE'))
    if not path.is_file():
        fail(f"File not found: {path}")
    df = pd.read_csv(path)
    tcol = param('TIME_COL') or next((c for c in df.columns if c.lower().startswith(('time', 't_', 'minutes', 'elapsed'))), None)
    vcol = param('VALUE_COL') or next((c for c in df.columns if c != tcol and pd.api.types.is_numeric_dtype(df[c])), None)
    if tcol not in df.columns or vcol not in df.columns:
        fail(f"Pass time_col and value_col; columns are {list(df.columns)}")
    Q, r = num('PUMPING_RATE', required=True), num('DISTANCE', required=True)
    unit = param('TIME_UNIT', 'minutes')
    to_days = {'minutes': 1 / 1440, 'hours': 1 / 24, 'days': 1.0}.get(unit)
    if to_days is None:
        fail("time_unit must be minutes, hours or days")
    t = pd.to_numeric(df[tcol], errors='coerce') * to_days
    s = pd.to_numeric(df[vcol], errors='coerce') * (FT if vcol.lower().endswith('_ft') else 1.0)
    ok = (t > 0) & s.notna()
    t, s = t[ok].values, s[ok].values
    if param('ORIENTATION') == 'depth' or 'depth' in vcol.lower():
        s = s - s[0]
    if len(t) < 6:
        fail("Need 6 or more drawdown readings")
    method = param('METHOD', 'theis')
    # Cooper-Jacob on the later half in log time gives T, S and the Theis starting point.
    late = t >= np.exp(np.median(np.log(t)))
    slope, icpt = np.polyfit(np.log10(t[late]), s[late], 1)
    T_cj = 2.303 * Q / (4 * math.pi * slope)
    t0 = 10 ** (-icpt / slope)
    S_cj = 2.25 * T_cj * t0 / (r * r)
    if method == 'cooper_jacob':
        T, S = T_cj, S_cj
        fit = icpt + slope * np.log10(t)
    elif method == 'theis':
        f = lambda tt, lt, ls: theis_drawdown(tt, 10 ** lt, 10 ** ls, Q, r)
        try:
            (lt, ls), _ = optimize.curve_fit(f, t, s, p0=[math.log10(max(T_cj, 1e-6)), math.log10(min(max(S_cj, 1e-7), 0.5))], maxfev=20000)
        except RuntimeError as e:
            fail(f"Theis fit did not converge: {e}")
        T, S = 10 ** lt, 10 ** ls
        fit = theis_drawdown(t, T, S, Q, r)
    else:
        fail("method must be theis or cooper_jacob here; the Hantush-Jacob leaky solution runs with ttim (method at.hantush_jacob)")
    rmse = float(np.sqrt(np.mean((s - fit) ** 2)))
    u_max = float(r * r * S / (4 * T * t.min()))
    outd = out_dir()
    out = outd / f"{path.stem}_aquifer_parameters.csv"
    pd.DataFrame([{'method': method, 'transmissivity_m2_per_day': T, 'storativity': S, 'rmse_m': rmse,
                   'pumping_rate_m3_per_day': Q, 'distance_m': r, 'n': len(t)}]).to_csv(out, index=False)
    fig_path = None
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        from hydro_style import apply_publication_style, finalize_figure, PALETTE
        apply_publication_style(font_size=14, axes_linewidth=1.5)
        fig, ax = plt.subplots(figsize=(6.5, 4.5))
        ax.semilogx(t * 1440, s, 'o', color=PALETTE['blue_main'], ms=5, label='Observed')
        tt = np.logspace(np.log10(t.min()), np.log10(t.max()), 200)
        model = theis_drawdown(tt, T, S, Q, r) if method == 'theis' else icpt + slope * np.log10(tt)
        ax.semilogx(tt * 1440, model, '-', color=PALETTE['red_strong'], lw=2, label='Theis fit' if method == 'theis' else 'Cooper–Jacob line')
        ax.set_xlabel('Time since pumping began (min)')
        ax.set_ylabel('Drawdown (m)')
        ax.legend(loc='upper left')
        fig_path = outd / f"{path.stem}_aquifer_test.png"
        finalize_figure(fig, fig_path)
    except ImportError:
        pass
    result = {"output_file": str(out), "method": method, "transmissivity_m2_per_day": round(T, 3), "storativity": float(f'{S:.3g}'),
              "rmse_m": round(rmse, 4), "u_at_first_reading": round(u_max, 4), "cooper_jacob_valid_late": bool(r * r * S / (4 * T * t.max()) < 0.05)}
    if fig_path:
        result["figures"] = [{"file": str(fig_path), "caption": f"Drawdown against time with the {method.replace('_', '–').title()} fit"}]
    return result


def stream_depletion():
    T, S = num('TRANSMISSIVITY'), num('STORATIVITY')
    aq = param('AQUIFER')
    if aq and Path(aq).is_file():
        row = pd.read_csv(aq).iloc[0]
        T = T or float(row['transmissivity_m2_per_day'])
        S = S or float(row['storativity'])
    if not T or not S:
        fail("Pass transmissivity and storativity, or the parameters file of an aquifer test (aquifer)")
    d, Q = num('DISTANCE', required=True), num('PUMPING_RATE', required=True)
    days = int(num('DAYS', 365))
    lam = num('STREAMBED_CONDUCTANCE')
    method = param('METHOD', 'hunt1999' if lam else 'glover_balmer')
    t = np.arange(1, days + 1, dtype=float)
    c = S * d * d / (4 * T * t)
    if method == 'glover_balmer':
        frac = special.erfc(np.sqrt(c))
    elif method == 'hunt1999':
        if not lam:
            fail("hunt1999 needs streambed_conductance (m/day)")
        b = np.sqrt(lam * lam * t / (4 * S * T)) + np.sqrt(c)
        # exp(a) erfc(b) with a = b^2 - c, written with erfcx to avoid overflow.
        frac = special.erfc(np.sqrt(c)) - special.erfcx(b) * np.exp(-c)
    else:
        fail("method must be glover_balmer or hunt1999")
    out = out_dir() / f"stream_depletion_{method}.csv"
    pd.DataFrame({'day': t.astype(int), 'depletion_fraction': frac.round(5), 'depletion_m3_per_day': (frac * Q).round(3),
                  'depletion_cfs': (frac * Q / 86400 / FT ** 3).round(5)}).to_csv(out, index=False)
    return {"output_file": str(out), "method": method, "transmissivity_m2_per_day": T, "storativity": S, "distance_m": d,
            "pumping_rate_m3_per_day": Q, "streambed_conductance_m_per_day": lam,
            "fraction_at_end": round(float(frac[-1]), 4), "days_to_half": int(t[np.argmax(frac >= 0.5)]) if (frac >= 0.5).any() else None}


def mann_kendall(x):
    n = len(x)
    s = sum(np.sign(x[j] - x[i]) for i in range(n - 1) for j in range(i + 1, n))
    _, counts = np.unique(x, return_counts=True)
    var = (n * (n - 1) * (2 * n + 5) - sum(c * (c - 1) * (2 * c + 5) for c in counts)) / 18.0
    z = (s - np.sign(s)) / math.sqrt(var) if var > 0 and s != 0 else 0.0
    return s, 2 * (1 - stats.norm.cdf(abs(z))), s / (0.5 * n * (n - 1))


def well_trends():
    df, vcol, orient, units, path = read_levels()
    start_month = int(num('YEAR_START_MONTH', 10))
    min_years = int(num('MIN_YEARS', 10))
    alpha = num('ALPHA', 0.05)
    df['water_year'] = water_year(df['date'], start_month)
    rows = []
    for site, g in df.groupby('site'):
        a = g.groupby('water_year')['value'].mean()
        if len(a) < min_years:
            continue
        yrs, x = a.index.values.astype(float), a.values
        s, p, tau = mann_kendall(x)
        slopes = [(x[j] - x[i]) / (yrs[j] - yrs[i]) for i in range(len(x) - 1) for j in range(i + 1, len(x))]
        rows.append({'site': site, 'n_years': len(a), 'first_year': int(yrs[0]), 'last_year': int(yrs[-1]),
                     'mk_s': int(s), 'kendall_tau': round(tau, 3), 'p_value': p, f'sen_slope_{units}_per_year': float(np.median(slopes))})
    if not rows:
        fail(f"No well has {min_years} or more water years")
    res = pd.DataFrame(rows).sort_values('p_value').reset_index(drop=True)
    m = len(res)
    q = res['p_value'] * m / (np.arange(m) + 1)
    res['q_value'] = np.minimum.accumulate(q[::-1])[::-1].clip(upper=1)
    res['significant_fdr'] = res['q_value'] <= alpha
    slope = res[f'sen_slope_{units}_per_year']
    falling = slope > 0 if orient == 'depth' else slope < 0
    res['direction'] = np.where(~res['significant_fdr'], 'no significant trend', np.where(falling, 'declining', 'rising'))
    sites = param('SITES')
    if sites and Path(sites).is_file():
        meta = pd.read_csv(sites)
        keep = [c for c in ('site', 'lat', 'lon', 'well_depth_ft', 'national_aquifer_code', 'aquifer_code') if c in meta.columns]
        res = res.merge(meta[keep], on='site', how='left')
    out = out_dir() / f"{path.stem}_well_trends.csv"
    res.to_csv(out, index=False)
    counts = res['direction'].value_counts().to_dict()
    return {"output_file": str(out), "n_wells": m, "alpha_fdr": alpha, "counts": counts, "orientation": orient,
            "median_sen_slope": float(slope.median()), "slope_units": f"{units} per year ({vcol})",
            "method": "Mann-Kendall and Sen slope on water-year means per well; Benjamini-Hochberg false discovery rate"}


ANALYSES = {'signatures': signatures, 'statistics': statistics, 'sgi': sgi, 'wtf_recharge': wtf_recharge,
            'barometric': barometric, 'aquifer_test': aquifer_test, 'stream_depletion': stream_depletion,
            'well_trends': well_trends}


def main():
    name = param('ANALYSIS')
    if name not in ANALYSES:
        fail(f"analysis must be one of {sorted(ANALYSES)}, got '{name}'")
    emit({"type": "start", "message": f"Groundwater analysis: {name}"})
    result = ANALYSES[name]()
    result.update(type='complete', analysis=name)
    emit(result)


if __name__ == '__main__':
    main()
