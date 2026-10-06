#!/usr/bin/env python3
"""
hydro-flood-frequency/run.py
Log-Pearson Type III flood frequency analysis of an annual peak series.

Method (IACWD Bulletin 17B procedures; B17C's EMA and multiple Grubbs-Beck
censoring are NOT implemented):
  - Annual maxima by water year (Oct-Sep). A daily series is reduced to water-
    year maxima using only years with >= min_days_per_year observations; a
    series with at most one row per water year is taken as an annual peak file.
  - Method of moments on log10 flows; station skew, optionally weighted with a
    regional skew by inverse mean-square error (B17B eq. 5 / Wallis et al.).
  - Quantiles from exact Pearson III frequency factors (scipy.stats.pearson3).
  - Confidence limits from the B17B non-central-t approximation (Appendix 9).
  - Grubbs-Beck single low-outlier screen (B17B); outliers are reported, not censored.
  - Goodness of fit: Anderson-Darling statistic of log10 peaks against the
    fitted Pearson III, p-value by parametric bootstrap.

Env params:
  SKILL_PARAM_FILE               CSV with daily flows or annual peaks (required)
  SKILL_PARAM_DATE_COL           default: date
  SKILL_PARAM_FLOW_COL           default: flow_cfs
  SKILL_PARAM_CONFIDENCE         two-sided confidence level, default 0.9
  SKILL_PARAM_REGIONAL_SKEW      optional regional (generalized) skew
  SKILL_PARAM_REGIONAL_SKEW_MSE  MSE of the regional skew (default 0.302, B17B national map)
  SKILL_PARAM_MIN_DAYS_PER_YEAR  completeness threshold for daily input, default 330
  SKILL_PARAM_OUTPUT_DIR         default: Analysis/outputs
"""
import os
import sys
import json
import csv
import math
from pathlib import Path
from datetime import datetime

import numpy as np
from scipy import stats

RETURN_PERIODS = [2, 5, 10, 25, 50, 100, 200, 500]
BOOTSTRAP_REPS = 1000


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def water_year(d):
    return d.year + 1 if d.month >= 10 else d.year


def lp3_moments(logs):
    n = logs.size
    mean = logs.mean()
    std = logs.std(ddof=1)
    skew = n * np.sum((logs - mean) ** 3) / ((n - 1) * (n - 2) * std ** 3)
    return mean, std, skew


def station_skew_mse(skew, n):
    """B17B mean-square error of station skew."""
    g = abs(skew)
    a = -0.33 + 0.08 * g if g <= 0.9 else -0.52 + 0.30 * g
    b = 0.94 - 0.26 * g if g <= 1.5 else 0.55
    return 10 ** (a - b * math.log10(n / 10))


def grubbs_beck_low(logs, mean, std):
    """B17B one-sided 10% Grubbs-Beck low-outlier threshold (log10 units)."""
    n = logs.size
    kn = -0.9043 + 3.345 * math.sqrt(math.log10(n)) - 0.4046 * math.log10(n)
    return mean - kn * std


def confidence_limits(k, n, z):
    """B17B Appendix 9 approximation: returns (K_lower, K_upper)."""
    a = 1 - z ** 2 / (2 * (n - 1))
    b = k ** 2 - z ** 2 / n
    root = math.sqrt(max(k ** 2 - a * b, 0.0))
    return (k - root) / a, (k + root) / a


def anderson_darling(x_sorted, cdf):
    n = x_sorted.size
    f = np.clip(cdf(x_sorted), 1e-12, 1 - 1e-12)
    i = np.arange(1, n + 1)
    return -n - np.sum((2 * i - 1) * (np.log(f) + np.log(1 - f[::-1]))) / n


def ad_bootstrap_pvalue(logs, mean, std, skew, rng):
    def fitted_cdf(m, s, g):
        return lambda x: stats.pearson3.cdf(x, g, loc=m, scale=s)

    a2_obs = anderson_darling(np.sort(logs), fitted_cdf(mean, std, skew))
    n = logs.size
    exceed = 0
    for _ in range(BOOTSTRAP_REPS):
        sample = stats.pearson3.rvs(skew, loc=mean, scale=std, size=n, random_state=rng)
        m, s, g = lp3_moments(sample)
        if anderson_darling(np.sort(sample), fitted_cdf(m, s, g)) >= a2_obs:
            exceed += 1
    return float(a2_obs), (exceed + 1) / (BOOTSTRAP_REPS + 1)


def load_series(path, date_col, flow_col):
    rows = []
    with open(path, newline='') as f:
        reader = csv.DictReader(f)
        missing = [c for c in (date_col, flow_col) if c not in (reader.fieldnames or [])]
        if missing:
            fail(f"Column(s) {missing} not in {path.name}; available: {reader.fieldnames}. Pass date_col/flow_col.")
        for row in reader:
            try:
                d = datetime.strptime(row[date_col].strip()[:10], '%Y-%m-%d')
                v = float(row[flow_col])
            except (ValueError, TypeError):
                continue
            if math.isfinite(v):
                rows.append((d, v))
    return rows


def main():
    emit({"type": "start", "message": "Flood frequency analysis starting"})
    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    flow_col = os.environ.get('SKILL_PARAM_FLOW_COL', 'flow_cfs')
    conf = float(os.environ.get('SKILL_PARAM_CONFIDENCE', '0.9'))
    regional_skew = os.environ.get('SKILL_PARAM_REGIONAL_SKEW')
    regional_mse = float(os.environ.get('SKILL_PARAM_REGIONAL_SKEW_MSE', '0.302'))
    min_days = int(os.environ.get('SKILL_PARAM_MIN_DAYS_PER_YEAR', '330'))
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not file_path.is_file():
        fail(f"File not found: {file_path}")
    rows = load_series(file_path, date_col, flow_col)
    if not rows:
        fail(f"No valid rows parsed from {file_path.name} (date_col={date_col}, flow_col={flow_col})")

    by_wy = {}
    for d, v in rows:
        by_wy.setdefault(water_year(d), []).append((v, d))
    series_type = 'annual_peaks' if max(len(v) for v in by_wy.values()) == 1 else 'daily'

    dropped_incomplete = []
    peaks = {}
    for wy, vals in sorted(by_wy.items()):
        if series_type == 'daily' and len(vals) < min_days:
            dropped_incomplete.append(wy)
            continue
        peaks[wy] = max(vals)
    zero_years = [wy for wy, (q, _) in peaks.items() if q <= 0]
    peaks = {wy: p for wy, p in peaks.items() if p[0] > 0}
    n = len(peaks)
    emit({"type": "progress", "message": f"{series_type}: {n} water years"
          + (f", {len(dropped_incomplete)} incomplete years dropped" if dropped_incomplete else "")})
    if n < 10:
        fail(f"Need >= 10 water years of annual peaks, have {n}"
             + (f" ({len(dropped_incomplete)} years dropped for < {min_days} days of data)" if dropped_incomplete else ""))

    q = np.array([p[0] for p in peaks.values()])
    logs = np.log10(q)
    mean_log, std_log, station_skew = lp3_moments(logs)

    skew = station_skew
    skew_source = 'station'
    mse_station = station_skew_mse(station_skew, n)
    if regional_skew not in (None, ''):
        g_r = float(regional_skew)
        skew = (regional_mse * station_skew + mse_station * g_r) / (regional_mse + mse_station)
        skew_source = 'weighted'

    low_threshold = grubbs_beck_low(logs, mean_log, std_log) if n >= 10 else None
    low_outliers = [wy for wy, p in peaks.items() if math.log10(p[0]) < low_threshold]
    emit({"type": "progress", "message": f"LP3: mean_log={mean_log:.4f}, std_log={std_log:.4f}, skew={skew:.4f} ({skew_source})"})

    z = stats.norm.ppf(0.5 + conf / 2)
    results = []
    for T in RETURN_PERIODS:
        p_exceed = 1.0 / T
        k = float(stats.pearson3.ppf(1 - p_exceed, skew))
        k_lo, k_hi = confidence_limits(k, n, z)
        results.append({
            'return_period_yr': T,
            'exceedance_prob': round(p_exceed, 4),
            'frequency_factor_K': round(k, 4),
            'flow_cfs': round(10 ** (mean_log + k * std_log), 1),
            'ci_low_cfs': round(10 ** (mean_log + k_lo * std_log), 1),
            'ci_high_cfs': round(10 ** (mean_log + k_hi * std_log), 1),
        })

    rng = np.random.default_rng(17)
    ad_stat, ad_p = ad_bootstrap_pvalue(logs, mean_log, std_log, skew, rng)

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = file_path.stem
    out_csv = out_dir / f"{stem}_flood_frequency.csv"
    with open(out_csv, 'w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)

    # Weibull plotting positions for the empirical frequency curve
    order = sorted(peaks.items(), key=lambda kv: -kv[1][0])
    ams_csv = out_dir / f"{stem}_ams.csv"
    with open(ams_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['water_year', 'peak_date', 'annual_peak_cfs', 'rank', 'weibull_exceedance_prob', 'empirical_return_period_yr'])
        for rank, (wy, (qp, d)) in enumerate(order, start=1):
            p = rank / (n + 1)
            writer.writerow([wy, d.strftime('%Y-%m-%d'), round(qp, 2), rank, round(p, 4), round(1 / p, 2)])

    emit({
        "type": "complete",
        "method": "LP3, method of moments on log10, Bulletin 17B confidence limits (not B17C EMA)",
        "output_file": str(out_csv),
        "outputs": [str(out_csv), str(ams_csv)],
        "series_type": series_type,
        **({"note": "Annual maxima of daily means underestimate instantaneous peaks; for design flows "
                    "use an annual peak series (hydro-fetch-usgs product=peaks)."} if series_type == 'daily' else {}),
        "n_years": n,
        "water_years": [min(peaks), max(peaks)],
        "incomplete_years_dropped": dropped_incomplete,
        "zero_flow_years_excluded": zero_years,
        "lp3_params": {"mean_log": round(mean_log, 4), "std_log": round(std_log, 4),
                       "station_skew": round(station_skew, 4), "skew_used": round(skew, 4),
                       "skew_source": skew_source},
        "low_outliers_grubbs_beck": {"threshold_cfs": round(10 ** low_threshold, 1), "water_years": low_outliers},
        "confidence_level": conf,
        "confidence_pct": round(100 * conf),
        "return_periods": results,
        "q100_cfs": next(r['flow_cfs'] for r in results if r['return_period_yr'] == 100),
        "goodness_of_fit": {"anderson_darling_A2": round(ad_stat, 4), "bootstrap_pvalue": round(ad_p, 4),
                            "bootstrap_reps": BOOTSTRAP_REPS},
        "claim_result": {
            "at_least_10_peaks": True,
            "record_gt_30yr": n >= 30,
            "distribution_fit_pass": ad_p > 0.05,
            "no_low_outliers": not low_outliers,
            "n_years": n,
        },
    })


if __name__ == '__main__':
    main()
