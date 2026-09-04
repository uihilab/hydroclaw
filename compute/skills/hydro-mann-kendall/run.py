#!/usr/bin/env python3
"""
hydro-mann-kendall/run.py

Monotonic trend detection with four tests:
  1. Original Mann-Kendall (MK)
  2. Modified Mann-Kendall with autocorrelation correction (Hamed & Rao 1998)
  3. Pettitt change-point test
  4. Sen's slope estimator

Env vars:
  SKILL_PARAM_FILE       input CSV
  SKILL_PARAM_DATE_COL   date column (default: date)
  SKILL_PARAM_VALUE_COL  value column (default: auto-detect first numeric)
  SKILL_PARAM_ALPHA      significance level (default: 0.05)
  SKILL_PARAM_OUTPUT_DIR output directory (default: Analysis/outputs)
"""
import os, sys, json, csv, math
from pathlib import Path
from datetime import datetime

def emit(obj): print(json.dumps(obj), flush=True)

# ── Normal distribution utilities (no scipy needed) ──────────────────────────
def erf(x):
    """Approximation of the error function."""
    a = [0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429]
    p = 0.3275911
    sign = 1 if x >= 0 else -1
    x = abs(x)
    t = 1.0 / (1.0 + p * x)
    y = 1.0 - (((((a[4]*t + a[3])*t) + a[2])*t + a[1])*t + a[0]) * t * math.exp(-x*x)
    return sign * y

def norm_cdf(z):
    return 0.5 * (1 + erf(z / math.sqrt(2)))

def norm_sf(z):
    return 1 - norm_cdf(z)

def pvalue_2sided(z):
    return 2 * norm_sf(abs(z))

# ── Mann-Kendall S statistic ─────────────────────────────────────────────────
def mk_s(data):
    n = len(data)
    s = 0
    for i in range(n - 1):
        for j in range(i + 1, n):
            diff = data[j] - data[i]
            if diff > 0:   s += 1
            elif diff < 0: s -= 1
    return s

def mk_variance(data):
    """Variance of S under H0 (with ties correction)."""
    n = len(data)
    # Count ties
    from collections import Counter
    counts = Counter(data)
    tie_sum = sum(t * (t - 1) * (2 * t + 5) for t in counts.values() if t > 1)
    var_s = (n * (n - 1) * (2 * n + 5) - tie_sum) / 18.0
    return var_s

def mk_z(s, var_s):
    if var_s <= 0: return 0.0
    if s > 0:   return (s - 1) / math.sqrt(var_s)
    if s < 0:   return (s + 1) / math.sqrt(var_s)
    return 0.0

# ── Modified MK (autocorrelation correction) ─────────────────────────────────
def autocorr_lag(data, lag):
    n = len(data)
    mean = sum(data) / n
    num = sum((data[i] - mean) * (data[i + lag] - mean) for i in range(n - lag))
    den = sum((x - mean)**2 for x in data)
    return num / den if den > 0 else 0.0

def modified_mk_variance(data, var_s):
    """Hamed & Rao (1998) variance correction for autocorrelated series."""
    n = len(data)
    ns_ratio = n / (n - 1)  # simplified
    # Compute sum of rank-based autocorrelations at lags 1..n-1
    from collections import defaultdict
    # Rank transform
    sorted_vals = sorted(enumerate(data), key=lambda x: x[1])
    ranks = [0.0] * n
    for rank, (idx, _) in enumerate(sorted_vals, 1):
        ranks[idx] = float(rank)

    correction = 1.0
    for lag in range(1, n - 1):
        rho = autocorr_lag(ranks, lag)
        correction += (2.0 * (n - lag) / n) * rho

    return var_s * correction

# ── Pettitt change-point ──────────────────────────────────────────────────────
def pettitt(data):
    """Pettitt (1979) change-point test. Returns (change_year_idx, U_statistic, p_approx)."""
    n = len(data)
    U = [0] * (n + 1)
    for t in range(1, n + 1):
        s = 0
        for i in range(1, t + 1):
            for j in range(t + 1, n + 1):
                diff = data[j - 1] - data[i - 1]
                if diff > 0:   s += 1
                elif diff < 0: s -= 1
        U[t] = s

    K = max(abs(u) for u in U[1:])
    t_cp = [i for i in range(1, n + 1) if abs(U[i]) == K][0]

    # Approximate p-value: p ≈ 2 * exp(-6 K² / (n³ + n²))
    try:
        p = 2.0 * math.exp(-6.0 * K**2 / (n**3 + n**2))
    except OverflowError:
        p = 0.0
    p = min(1.0, p)

    return t_cp - 1, K, p  # 0-indexed

# ── Sen's slope ───────────────────────────────────────────────────────────────
def sens_slope(data):
    n = len(data)
    slopes = []
    for i in range(n - 1):
        for j in range(i + 1, n):
            if j != i:
                slopes.append((data[j] - data[i]) / (j - i))
    if not slopes: return 0.0
    slopes.sort()
    m = len(slopes)
    return slopes[m // 2] if m % 2 == 1 else (slopes[m//2 - 1] + slopes[m//2]) / 2

# ── Main ──────────────────────────────────────────────────────────────────────
def main():
    emit({"type": "start", "message": "Mann-Kendall trend analysis starting"})

    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col  = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    value_col = os.environ.get('SKILL_PARAM_VALUE_COL', '')
    alpha     = float(os.environ.get('SKILL_PARAM_ALPHA', '0.05'))
    out_dir   = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not file_path.exists():
        emit({"type": "error", "message": f"File not found: {file_path}"}); sys.exit(1)

    rows = []
    header = []
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        for row in reader:
            rows.append(row)

    if not value_col:
        # Auto-detect first numeric column that isn't the date column
        for col in header:
            if col == date_col: continue
            try:
                float(next(r[col] for r in rows if r.get(col, '').strip()))
                value_col = col; break
            except: pass

    if not value_col or value_col not in header:
        emit({"type": "error", "message": f"No numeric value column found in {header}"}); sys.exit(1)

    emit({"type": "progress", "message": f"Running MK trend test on '{value_col}' ({len(rows)} records)"})

    # Parse data
    data = []
    dates = []
    for row in rows:
        val_s = row.get(value_col, '').strip()
        date_s = row.get(date_col, '').strip()
        if val_s:
            try:
                data.append(float(val_s))
                dates.append(date_s)
            except: pass

    n = len(data)
    if n < 10:
        emit({"type": "error", "message": f"Need >= 10 data points, found {n}"}); sys.exit(1)

    # 1. Original MK
    S = mk_s(data)
    var_S = mk_variance(data)
    Z_mk = mk_z(S, var_S)
    p_mk = pvalue_2sided(Z_mk)
    trend_mk = 'increasing' if Z_mk > 0 and p_mk < alpha else 'decreasing' if Z_mk < 0 and p_mk < alpha else 'no_trend'
    emit({"type": "progress", "message": f"MK: S={S}, Z={Z_mk:.3f}, p={p_mk:.4f} → {trend_mk}"})

    # 2. Modified MK (autocorrelation correction)
    var_S_mod = modified_mk_variance(data, var_S)
    Z_mmk = mk_z(S, var_S_mod)
    p_mmk = pvalue_2sided(Z_mmk)
    trend_mmk = 'increasing' if Z_mmk > 0 and p_mmk < alpha else 'decreasing' if Z_mmk < 0 and p_mmk < alpha else 'no_trend'
    emit({"type": "progress", "message": f"Modified MK: Z={Z_mmk:.3f}, p={p_mmk:.4f} → {trend_mmk}"})

    # 3. Sen's slope
    slope = sens_slope(data)
    # Annualize based on approximate record length
    record_years = n / 12.0  # assume monthly if not specified
    slope_per_decade = slope * 12 * 10  # per decade (monthly assumption)
    emit({"type": "progress", "message": f"Sen's slope: {slope:.6f} per step ({slope_per_decade:.4f} per decade)"})

    # 4. Pettitt change-point
    cp_idx, K_pettitt, p_pettitt = pettitt(data)
    cp_date = dates[cp_idx] if cp_idx < len(dates) else None
    emit({"type": "progress", "message": f"Pettitt change-point: idx={cp_idx}, date={cp_date}, p={p_pettitt:.4f}"})

    # Mean before/after change point
    mean_before = sum(data[:cp_idx]) / cp_idx if cp_idx > 0 else None
    mean_after  = sum(data[cp_idx:]) / (n - cp_idx) if cp_idx < n else None

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = file_path.stem
    out_json = out_dir / f"{stem}_trend.json"

    result = {
        "type": "complete",
        "variable": value_col,
        "n_records": n,
        "mann_kendall": {
            "S": S, "Z": round(Z_mk, 4), "p_value": round(p_mk, 4),
            "trend": trend_mk, "significant": p_mk < alpha
        },
        "modified_mann_kendall": {
            "Z": round(Z_mmk, 4), "p_value": round(p_mmk, 4),
            "trend": trend_mmk, "significant": p_mmk < alpha,
            "note": "Hamed & Rao 1998 autocorrelation correction"
        },
        "sens_slope": {
            "slope_per_step": round(slope, 6),
            "slope_per_decade": round(slope_per_decade, 4),
            "units_per_decade": f"{value_col} per decade (monthly timestep assumed)"
        },
        "pettitt_change_point": {
            "index": cp_idx,
            "date": cp_date,
            "K_statistic": K_pettitt,
            "p_value": round(p_pettitt, 4),
            "significant": p_pettitt < alpha,
            "mean_before": round(mean_before, 4) if mean_before else None,
            "mean_after":  round(mean_after, 4)  if mean_after  else None,
        },
        "claim_result": {
            "series_gt_20yr":    record_years >= 20,
            "autocorr_checked":  True,
            "trend_detected":    p_mmk < alpha,
            "trend_direction":   trend_mmk
        }
    }

    with open(out_json, 'w') as f:
        json.dump(result, f, indent=2)

    emit(result)

if __name__ == '__main__':
    main()
