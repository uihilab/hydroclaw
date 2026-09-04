#!/usr/bin/env python3
"""
hydro-spi-computation/run.py
Computes SPI (and optionally SPEI) at multiple timescales.

Reads params from environment variables set by the HydroClaw executor:
  SKILL_PARAM_PRECIP_FILE  - path to monthly precip CSV
  SKILL_PARAM_PET_FILE     - (optional) path to monthly PET CSV
  SKILL_PARAM_SCALES       - JSON array of timescales, e.g. [3,6,12]
  SKILL_PARAM_DATE_COL     - date column name (default: date)
  SKILL_PARAM_PRECIP_COL   - precip column name (default: precip_mm)
  SKILL_PARAM_OUTPUT_DIR   - output directory (default: Analysis/outputs)

Outputs progress as JSON lines to stdout.
Final line is a JSON summary with claim_result fields.
"""
import os
import sys
import json
import math
import warnings
from pathlib import Path
from datetime import datetime

warnings.filterwarnings('ignore')

def emit(obj):
    print(json.dumps(obj), flush=True)

def load_env():
    return {
        'precip_file': os.environ.get('SKILL_PARAM_PRECIP_FILE', ''),
        'pet_file': os.environ.get('SKILL_PARAM_PET_FILE', ''),
        'scales': json.loads(os.environ.get('SKILL_PARAM_SCALES', '[3,6,12]')),
        'date_col': os.environ.get('SKILL_PARAM_DATE_COL', 'date'),
        'precip_col': os.environ.get('SKILL_PARAM_PRECIP_COL', 'precip_mm'),
        'output_dir': os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'),
    }

def fit_gamma(data):
    """Fit gamma distribution to non-zero data. Returns (alpha, beta) or None."""
    try:
        from scipy.stats import gamma as gamma_dist, kstest
        nz = [x for x in data if x > 0]
        if len(nz) < 20:
            return None, None, 0.0
        alpha_hat = (len(nz) / sum(math.log(x) for x in nz)) ** -1
        # Simple MOM estimator
        mean_nz = sum(nz) / len(nz)
        var_nz = sum((x - mean_nz)**2 for x in nz) / (len(nz) - 1)
        alpha = mean_nz**2 / var_nz
        beta = var_nz / mean_nz
        # KS test
        _, p = kstest(nz, 'gamma', args=(alpha, 0, beta))
        return alpha, beta, p
    except Exception:
        return None, None, 0.0

def compute_spi(precip_series, scale):
    """Compute SPI for a given scale. Returns list of SPI values (same length, NaN for first scale-1 months)."""
    import numpy as np
    n = len(precip_series)
    spi = [float('nan')] * n
    for i in range(scale - 1, n):
        window = precip_series[i - scale + 1 : i + 1]
        alpha, beta, _ = fit_gamma(window)
        if alpha is None or beta is None:
            continue
        # Probability of zero precip
        q = sum(1 for x in window if x == 0) / len(window)
        # CDF value for each total
        total = sum(window)
        try:
            from scipy.stats import gamma as gamma_dist, norm
            if total == 0:
                prob = q
            else:
                prob = q + (1 - q) * gamma_dist.cdf(total, a=alpha, scale=beta)
            prob = max(0.0001, min(0.9999, prob))
            spi[i] = float(norm.ppf(prob))
        except Exception:
            pass
    return spi

def main():
    emit({"type": "start", "message": "SPI computation starting"})
    p = load_env()

    if not p['precip_file']:
        emit({"type": "error", "message": "SKILL_PARAM_PRECIP_FILE is required"})
        sys.exit(1)

    precip_path = Path(p['precip_file'])
    if not precip_path.exists():
        emit({"type": "error", "message": f"Precipitation file not found: {precip_path}"})
        sys.exit(1)

    emit({"type": "progress", "message": f"Loading {precip_path.name}"})

    # --- Load data (pure stdlib CSV parsing) ---
    import csv
    rows = []
    with open(precip_path, newline='') as f:
        reader = csv.DictReader(f)
        for row in reader:
            try:
                date_str = row[p['date_col']].strip()
                val = float(row[p['precip_col']])
                rows.append({'date': date_str, 'precip': max(0.0, val)})
            except (KeyError, ValueError):
                pass

    if len(rows) < 24:
        emit({"type": "error", "message": f"Need at least 24 months of data, found {len(rows)}"})
        sys.exit(1)

    precip_vals = [r['precip'] for r in rows]
    record_years = len(rows) / 12.0

    emit({"type": "progress", "message": f"Loaded {len(rows)} months ({record_years:.1f} years)"})

    # --- Gamma fit check for claim validation ---
    _, _, gamma_pvalue = fit_gamma(precip_vals)
    emit({"type": "progress", "message": f"Gamma distribution fit p-value: {gamma_pvalue:.3f}"})

    # --- Compute SPI at each scale ---
    output_dir = Path(p['output_dir'])
    output_dir.mkdir(parents=True, exist_ok=True)

    results_by_scale = {}
    for scale in p['scales']:
        emit({"type": "progress", "message": f"Computing SPI-{scale}..."})
        spi_vals = compute_spi(precip_vals, scale)
        results_by_scale[f"SPI_{scale}"] = spi_vals

    # --- Write output CSV ---
    out_csv = output_dir / 'spi_timeseries.csv'
    scale_headers = [f"SPI_{s}" for s in p['scales']]
    with open(out_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['date', 'precip_mm'] + scale_headers)
        for i, row in enumerate(rows):
            spi_row = [results_by_scale[h][i] for h in scale_headers]
            # Format: NaN as empty string
            spi_str = ['' if math.isnan(v) else f"{v:.4f}" for v in spi_row]
            writer.writerow([row['date'], f"{row['precip']:.2f}"] + spi_str)

    # --- Current drought status (last non-NaN SPI-12 or SPI-6) ---
    primary_scale = max(s for s in p['scales'] if s <= 12)
    primary_key = f"SPI_{primary_scale}"
    last_spi = next((v for v in reversed(results_by_scale[primary_key]) if not math.isnan(v)), None)
    drought_category = "None"
    if last_spi is not None:
        if last_spi <= -2.0: drought_category = "Extreme (D4)"
        elif last_spi <= -1.5: drought_category = "Severe (D3)"
        elif last_spi <= -1.0: drought_category = "Moderate (D2)"
        elif last_spi <= -0.5: drought_category = "Abnormally Dry (D1)"

    # --- Write summary JSON ---
    summary = {
        "type": "complete",
        "record_months": len(rows),
        "record_years": round(record_years, 1),
        "scales_computed": p['scales'],
        "current_drought_category": drought_category,
        f"current_spi_{primary_scale}": round(last_spi, 3) if last_spi else None,
        "outputs": [str(out_csv)],
        "claim_result": {
            "record_years": round(float(record_years), 1),
            "record_gt_30yr": bool(record_years >= 30),
            "gamma_fit_pvalue": round(float(gamma_pvalue), 4),
            "gamma_fit_pass": bool(gamma_pvalue > 0.05)
        }
    }

    out_summary = output_dir / 'spi_summary.json'
    with open(out_summary, 'w') as f:
        json.dump(summary, f, indent=2)

    emit(summary)

if __name__ == '__main__':
    main()
