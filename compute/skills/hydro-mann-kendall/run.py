#!/usr/bin/env python3
"""
hydro-mann-kendall/run.py

Monotonic trend detection:
  1. Original Mann-Kendall (Mann 1945; Kendall 1975), tie-corrected variance
  2. Modified Mann-Kendall, Hamed & Rao (1998): variance inflated by the
     significant lag autocorrelations of the ranks of the Sen-detrended series
  3. Sen's (1968) slope, scaled to units per decade from the series' timestep
  4. Pettitt (1979) change-point test, asymptotic p-value

The timestep is inferred from the median spacing of the dates. Sub-annual
series carry seasonality that violates the tests' i.i.d. assumption; the
result flags this, and series longer than MAX_N are refused (aggregate first
with hydro-resample, e.g. target_freq=annual).

Env vars:
  SKILL_PARAM_FILE       input CSV
  SKILL_PARAM_DATE_COL   date column (default: date)
  SKILL_PARAM_VALUE_COL  value column (required when the file has more than one numeric column)
  SKILL_PARAM_ALPHA      significance level (default: 0.05)
  SKILL_PARAM_OUTPUT_DIR output directory (default: Analysis/outputs)
"""
import os
import sys
import json
import csv
import re
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / '_shared'))
from hydroclaw import value_columns  # noqa: E402
from datetime import datetime

import numpy as np
from scipy import stats

MAX_N = 5000
STEPS_PER_DECADE = {'daily': 3652.425, 'weekly': 3652.425 / 7, 'monthly': 120, 'seasonal': 40, 'annual': 10}


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def mk_s(x):
    n = x.size
    return int(sum(np.sign(x[i + 1:] - x[i]).sum() for i in range(n - 1)))


def mk_var(x):
    n = x.size
    _, counts = np.unique(x, return_counts=True)
    ties = counts[counts > 1]
    return (n * (n - 1) * (2 * n + 5) - np.sum(ties * (ties - 1) * (2 * ties + 5))) / 18.0


def mk_z(s, var_s):
    if var_s <= 0 or s == 0:
        return 0.0
    return (s - np.sign(s)) / np.sqrt(var_s)


def sens_slope(x):
    n = x.size
    slopes = np.concatenate([(x[i + 1:] - x[i]) / np.arange(1, n - i) for i in range(n - 1)])
    return float(np.median(slopes))


def acf(x):
    y = x - x.mean()
    n = y.size
    acov = np.correlate(y, y, 'full')[n - 1:] / n
    return acov / acov[0]


def hamed_rao_factor(x, slope, alpha):
    n = x.size
    detrended = x - np.arange(1, n + 1) * slope
    rho = acf(stats.rankdata(detrended))
    bound = stats.norm.ppf(1 - alpha / 2) / np.sqrt(n)
    k = np.arange(1, n)
    sig = np.abs(rho[1:n]) > bound
    k, r = k[sig], rho[1:n][sig]
    total = np.sum((n - k) * (n - k - 1) * (n - k - 2) * r)
    return 1 + 2 / (n * (n - 1) * (n - 2)) * total, int(sig.sum())


def pettitt(x):
    n = x.size
    v = np.array([np.sign(x[t] - x).sum() for t in range(n)])
    u = np.cumsum(v)[:-1]  # U_t for t = 1..n-1
    k = np.abs(u).max()
    t = int(np.argmax(np.abs(u))) + 1  # size of the first segment
    p = min(1.0, 2.0 * np.exp(-6.0 * k ** 2 / (n ** 3 + n ** 2)))
    return t, int(k), float(p)


def timestep_label(days):
    if days < 1.5:
        return 'daily'
    if days < 10:
        return 'weekly'
    if days < 40:
        return 'monthly'
    if days < 120:
        return 'seasonal'
    return 'annual'


def trend_label(z, p, alpha):
    if p >= alpha:
        return 'no_trend'
    return 'increasing' if z > 0 else 'decreasing'


def main():
    emit({"type": "start", "message": "Mann-Kendall trend analysis starting"})
    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    value_col = os.environ.get('SKILL_PARAM_VALUE_COL', '')
    alpha = float(os.environ.get('SKILL_PARAM_ALPHA', '0.05'))
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not file_path.is_file():
        fail(f"File not found: {file_path}")
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        rows = list(reader)
    if date_col not in header:
        fail(f"Date column '{date_col}' not in {header}. Pass date_col.")

    if not value_col:
        numeric = []
        for col in header:
            if col == date_col:
                continue
            sample = next((r[col] for r in rows if (r.get(col) or '').strip()), None)
            try:
                float(sample)
                numeric.append(col)
            except (TypeError, ValueError):
                pass
        numeric = value_columns(numeric, {c: [r.get(c) for r in rows] for c in numeric})
        if len(numeric) != 1:
            fail(f"Pass value_col: numeric columns in {file_path.name} are {numeric}")
        value_col = numeric[0]
    elif value_col not in header:
        fail(f"value_col '{value_col}' not in {header}")

    def when(v):
        """A date, or a year (an annual series keyed by water_year / year), as the time of the value."""
        s = str(v or '').strip()
        if re.fullmatch(r'\d{4}(\.0+)?', s):
            return datetime(int(float(s)), 1, 1)
        return datetime.strptime(s[:10], '%Y-%m-%d')

    pairs = []
    for r in rows:
        try:
            pairs.append((when(r[date_col]), float(r[value_col])))
        except (ValueError, TypeError, AttributeError):
            continue
    pairs = [(d, v) for d, v in pairs if np.isfinite(v)]
    pairs.sort()
    n = len(pairs)
    if n < 10:
        fail(f"Need >= 10 valid ({date_col}, {value_col}) rows, parsed {n}")
    if n > MAX_N:
        fail(f"{n} values is too many for a pairwise trend test; aggregate first "
             "(hydro-resample target_freq=annual, agg=mean or max).")

    dates = [d for d, _ in pairs]
    x = np.array([v for _, v in pairs])
    step_days = float(np.median(np.diff([d.toordinal() for d in dates])))
    timestep = timestep_label(step_days)
    record_years = ((dates[-1] - dates[0]).days + step_days) / 365.2425
    emit({"type": "progress", "message": f"'{value_col}': {n} {timestep} values, {record_years:.1f} years"})

    s = mk_s(x)
    var_s = mk_var(x)
    z = mk_z(s, var_s)
    p = 2 * stats.norm.sf(abs(z))
    tau = s / (0.5 * n * (n - 1))

    slope = sens_slope(x)
    intercept = float(np.median(x) - slope * np.median(np.arange(n)))
    factor, n_sig_lags = hamed_rao_factor(x, slope, alpha)
    z_mod = mk_z(s, var_s * factor)
    p_mod = 2 * stats.norm.sf(abs(z_mod))

    cp_t, k_pettitt, p_pettitt = pettitt(x)
    emit({"type": "progress", "message": f"MK Z={z:.3f} p={p:.4f}; modified p={p_mod:.4f}; Sen slope={slope:.6g}/step"})

    slope_per_decade = slope * STEPS_PER_DECADE[timestep]
    result = {
        "type": "complete",
        "variable": value_col,
        "n_records": n,
        "period": [dates[0].strftime('%Y-%m-%d'), dates[-1].strftime('%Y-%m-%d')],
        "timestep": timestep,
        "timestep_days": step_days,
        "record_years": round(record_years, 1),
        "mann_kendall": {"S": s, "var_S": round(var_s, 2), "Z": round(z, 4), "tau": round(tau, 4),
                         "p_value": round(p, 6), "trend": trend_label(z, p, alpha), "significant": bool(p < alpha)},
        "modified_mann_kendall": {"Z": round(z_mod, 4), "p_value": round(p_mod, 6),
                                  "variance_factor": round(factor, 4), "significant_lags": n_sig_lags,
                                  "trend": trend_label(z_mod, p_mod, alpha), "significant": bool(p_mod < alpha),
                                  "method": "Hamed & Rao (1998)"},
        "sens_slope": {"slope_per_step": round(slope, 6), "intercept": round(intercept, 6),
                       "slope_per_decade": round(slope_per_decade, 4),
                       "units": f"{value_col} per decade ({timestep} timestep)"},
        "pettitt_change_point": {"last_index_before_change": cp_t - 1, "date": dates[cp_t - 1].strftime('%Y-%m-%d'),
                                 "K_statistic": k_pettitt, "p_value": round(p_pettitt, 6),
                                 "significant": bool(p_pettitt < alpha),
                                 "mean_before": round(float(x[:cp_t].mean()), 4),
                                 "mean_after": round(float(x[cp_t:].mean()), 4)},
        "claim_result": {
            "series_gt_20yr": bool(record_years >= 20),
            "annual_or_coarser": timestep == 'annual',
            "autocorr_checked": True,
            "trend_detected": bool(p_mod < alpha),
            "trend_direction": trend_label(z_mod, p_mod, alpha),
        },
    }
    if timestep != 'annual':
        result["warning"] = (f"{timestep} series: seasonality violates the i.i.d. assumption of these tests. "
                             "Prefer annual aggregates (hydro-resample target_freq=annual).")

    out_dir.mkdir(parents=True, exist_ok=True)
    out_json = out_dir / f"{file_path.stem}_trend.json"
    with open(out_json, 'w') as f:
        json.dump(result, f, indent=2)
    result["output_file"] = str(out_json)
    emit(result)


if __name__ == '__main__':
    main()
