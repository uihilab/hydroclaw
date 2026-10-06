#!/usr/bin/env python3
"""
hydro-spi-computation/run.py
Standardized Precipitation Index (McKee et al., 1993) at multiple timescales.

Method: for each timescale k, form k-month running precipitation totals; for
each calendar month separately, fit a gamma distribution (Thom, 1958 maximum-
likelihood approximation) to that month's non-zero totals across all years,
combine with the probability of zero precipitation, and transform the
cumulative probability to a standard normal deviate. Values are clipped to
[-3.09, 3.09], as in the climate_indices reference implementation.

Env params (set by the HydroClaw executor):
  SKILL_PARAM_PRECIP_FILE  monthly precipitation CSV (required; contiguous months)
  SKILL_PARAM_SCALES       JSON array of timescales in months (default [3,6,12])
  SKILL_PARAM_DATE_COL     date column (default: date)
  SKILL_PARAM_PRECIP_COL   precipitation column (default: precip_mm)
  SKILL_PARAM_OUTPUT_DIR   output directory (default: Analysis/outputs)
"""
import os
import sys
import json
import csv
from pathlib import Path
from datetime import datetime

import numpy as np
from scipy import stats

SPI_CLIP = 3.09
MIN_NONZERO_PER_MONTH = 10


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def thom_gamma(x):
    """Thom (1958) MLE approximation for gamma shape/scale from positive values."""
    mean = x.mean()
    a = np.log(mean) - np.mean(np.log(x))
    if a <= 0:
        return None
    shape = (1 + np.sqrt(1 + 4 * a / 3)) / (4 * a)
    return shape, mean / shape


def compute_spi(precip, months, scale):
    """precip: monthly totals (contiguous). months: calendar month (1-12) of each value."""
    n = len(precip)
    totals = np.full(n, np.nan)
    if n >= scale:
        csum = np.cumsum(np.insert(precip, 0, 0.0))
        totals[scale - 1:] = csum[scale:] - csum[:-scale]

    spi = np.full(n, np.nan)
    for m in range(1, 13):
        idx = np.where((months == m) & ~np.isnan(totals))[0]
        if idx.size == 0:
            continue
        vals = totals[idx]
        nonzero = vals[vals > 0]
        if nonzero.size < MIN_NONZERO_PER_MONTH:
            continue
        params = thom_gamma(nonzero)
        if params is None:
            continue
        shape, scale_param = params
        q_zero = (vals == 0).sum() / vals.size
        prob = q_zero + (1 - q_zero) * stats.gamma.cdf(vals, a=shape, scale=scale_param)
        spi[idx] = np.clip(stats.norm.ppf(prob), -SPI_CLIP, SPI_CLIP)
    return spi


def mckee_class(value):
    """McKee et al. (1993) dryness classes."""
    if value is None:
        return None
    if value <= -2.0:
        return "extremely dry"
    if value <= -1.5:
        return "severely dry"
    if value <= -1.0:
        return "moderately dry"
    if value < 1.0:
        return "near normal"
    if value < 1.5:
        return "moderately wet"
    if value < 2.0:
        return "very wet"
    return "extremely wet"


def main():
    emit({"type": "start", "message": "SPI computation starting"})
    precip_file = os.environ.get('SKILL_PARAM_PRECIP_FILE', '')
    scales = json.loads(os.environ.get('SKILL_PARAM_SCALES', '[3,6,12]'))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    precip_col = os.environ.get('SKILL_PARAM_PRECIP_COL', 'precip_mm')
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not precip_file:
        fail("SKILL_PARAM_PRECIP_FILE is required")
    path = Path(precip_file)
    if not path.exists():
        fail(f"Precipitation file not found: {path}")

    dates, precip = [], []
    with open(path, newline='') as f:
        reader = csv.DictReader(f)
        missing = [c for c in (date_col, precip_col) if c not in (reader.fieldnames or [])]
        if missing:
            fail(f"Column(s) {missing} not in {path.name}; available: {reader.fieldnames}. Pass date_col/precip_col.")
        for row in reader:
            try:
                d = datetime.strptime(row[date_col].strip()[:10], '%Y-%m-%d')
                v = float(row[precip_col])
            except (ValueError, TypeError):
                continue
            dates.append(d)
            precip.append(max(0.0, v))

    if len(precip) < 24:
        fail(f"Need at least 24 monthly values, parsed {len(precip)} from {path.name}")

    order = np.argsort(dates)
    dates = [dates[i] for i in order]
    precip = np.array(precip)[order]
    month_index = np.array([d.year * 12 + d.month for d in dates])
    if np.any(np.diff(month_index) != 1):
        fail("Input must be contiguous monthly totals (one row per month, no gaps or duplicates). "
             "Aggregate daily data first, e.g. hydro-resample with target_freq=monthly, agg=sum.")
    months = np.array([d.month for d in dates])
    years = len(precip) / 12.0
    emit({"type": "progress", "message": f"Loaded {len(precip)} months ({years:.1f} years)"})

    results = {}
    for s in scales:
        spi = compute_spi(precip, months, int(s))
        valid = spi[~np.isnan(spi)]
        if valid.size == 0:
            fail(f"SPI-{s} could not be computed: fewer than {MIN_NONZERO_PER_MONTH} non-zero totals per calendar month. "
                 f"A longer record is needed (30+ years recommended).")
        results[int(s)] = spi
        emit({"type": "progress", "message": f"SPI-{s}: {valid.size} values, range {valid.min():.2f} to {valid.max():.2f}"})

    out_dir.mkdir(parents=True, exist_ok=True)
    out_csv = out_dir / "spi_timeseries.csv"
    with open(out_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['date', 'precip_mm'] + [f"SPI_{s}" for s in results])
        for i, d in enumerate(dates):
            spi_cells = ['' if np.isnan(results[s][i]) else f"{results[s][i]:.4f}" for s in results]
            writer.writerow([d.strftime('%Y-%m-%d'), f"{precip[i]:.2f}"] + spi_cells)

    latest = {}
    for s, spi in results.items():
        last = next((float(v) for v in spi[::-1] if not np.isnan(v)), None)
        latest[f"SPI_{s}"] = {"value": round(last, 3) if last is not None else None, "class": mckee_class(last)}

    summary = {
        "type": "complete",
        "method": "SPI (McKee et al. 1993), per-calendar-month gamma fit (Thom 1958)",
        "output_file": str(out_csv),
        "record_months": len(precip),
        "record_years": round(years, 1),
        "scales_computed": list(results),
        "valid_values": {f"SPI_{s}": int((~np.isnan(v)).sum()) for s, v in results.items()},
        "latest": latest,
        "claim_result": {
            "record_years": round(years, 1),
            "record_gt_30yr": bool(years >= 30),
            "all_scales_computed": True,
        },
    }
    with open(out_dir / "spi_summary.json", 'w') as f:
        json.dump({k: v for k, v in summary.items() if k != "type"}, f, indent=2)
    emit(summary)


if __name__ == '__main__':
    main()
