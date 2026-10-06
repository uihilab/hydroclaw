#!/usr/bin/env python3
"""
hydro-water-balance/run.py
Catchment water balance, P - ET - dS = Q, at monthly and water-year scale.

Inputs may be daily or monthly; each file's timestep is detected from the
number of rows per month. Depths (P, ET) are summed to monthly totals and
flow rates averaged, using only months with >= 90% of days observed when the
input is daily. Streamflow in cfs or m3/s is converted to a depth over the
basin with the true number of days in each month.

Without ET the balance reports runoff ratio Q/P and the residual P - Q - dS
(an estimate of ET plus closure error). With ET it reports the closure
residual P - ET - dS - Q.

Env params:
  SKILL_PARAM_PRECIP_FILE      precipitation CSV, mm (required)
  SKILL_PARAM_STREAMFLOW_FILE  streamflow CSV (required)
  SKILL_PARAM_FLOW_UNITS       cfs (default) | cms | mm
  SKILL_PARAM_BASIN_AREA_KM2   drainage area, required unless flow_units=mm
  SKILL_PARAM_ET_FILE          ET CSV, mm (optional)
  SKILL_PARAM_GRACE_FILE       TWS anomaly CSV, mm (optional; dS = month-to-month change)
  SKILL_PARAM_DATE_COL         default: date
  SKILL_PARAM_PRECIP_COL       default: precip_mm
  SKILL_PARAM_FLOW_COL         default: flow_cfs
  SKILL_PARAM_ET_COL           default: pet_mm
  SKILL_PARAM_GRACE_COL        default: tws_mm
  SKILL_PARAM_OUTPUT_DIR       default: Analysis/outputs
"""
import os
import sys
import json
import csv
import math
import calendar
from pathlib import Path
from datetime import datetime
from collections import defaultdict

CFS_TO_M3S = 0.028316846592
MIN_MONTH_COVERAGE = 0.9


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def load_monthly(path, date_col, col, how, label):
    """Return ({(year, month): value}, timestep). how = 'sum' for depths, 'mean' for rates."""
    if not path.is_file():
        fail(f"{label} file not found: {path}")
    by_month = defaultdict(list)
    with open(path, newline='') as f:
        reader = csv.DictReader(f)
        missing = [c for c in (date_col, col) if c not in (reader.fieldnames or [])]
        if missing:
            fail(f"{label}: column(s) {missing} not in {path.name}; available: {reader.fieldnames}")
        for row in reader:
            try:
                d = datetime.strptime(row[date_col].strip()[:10], '%Y-%m-%d')
                v = float(row[col])
            except (ValueError, TypeError, AttributeError):
                continue
            if math.isfinite(v):
                by_month[(d.year, d.month)].append(v)
    if not by_month:
        fail(f"{label}: no valid ({date_col}, {col}) rows in {path.name}")

    daily = max(len(v) for v in by_month.values()) > 1
    out = {}
    for (y, m), vals in by_month.items():
        if daily:
            ndays = calendar.monthrange(y, m)[1]
            if len(vals) < MIN_MONTH_COVERAGE * ndays:
                continue
            out[(y, m)] = sum(vals) * ndays / len(vals) if how == 'sum' else sum(vals) / len(vals)
        else:
            out[(y, m)] = vals[0]
    return out, 'daily' if daily else 'monthly'


def main():
    emit({"type": "start", "message": "Water balance analysis starting"})
    env = os.environ.get
    date_col = env('SKILL_PARAM_DATE_COL', 'date')
    flow_units = env('SKILL_PARAM_FLOW_UNITS', 'cfs').strip().lower()
    area_s = env('SKILL_PARAM_BASIN_AREA_KM2', '').strip()
    out_dir = Path(env('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if flow_units not in ('cfs', 'cms', 'mm'):
        fail(f"flow_units must be cfs, cms or mm, got '{flow_units}'")
    area_km2 = None
    if flow_units != 'mm':
        try:
            area_km2 = float(area_s)
        except ValueError:
            fail(f"basin_area_km2 is required to convert streamflow in {flow_units} to depth "
                 "(hydro-fetch-usgs reports drainage_area_km2 for USGS gages)")
        if area_km2 <= 0:
            fail("basin_area_km2 must be positive")

    P, p_step = load_monthly(Path(env('SKILL_PARAM_PRECIP_FILE', '')), date_col, env('SKILL_PARAM_PRECIP_COL', 'precip_mm'), 'sum', 'Precipitation')
    Qr, q_step = load_monthly(Path(env('SKILL_PARAM_STREAMFLOW_FILE', '')), date_col, env('SKILL_PARAM_FLOW_COL', 'flow_cfs'), 'sum' if flow_units == 'mm' else 'mean', 'Streamflow')
    if flow_units == 'mm':
        Q = Qr
    else:
        to_m3s = CFS_TO_M3S if flow_units == 'cfs' else 1.0
        Q = {k: v * to_m3s * calendar.monthrange(*k)[1] * 86400 / (area_km2 * 1e6) * 1000 for k, v in Qr.items()}

    ET = {}
    if env('SKILL_PARAM_ET_FILE', '').strip():
        ET, _ = load_monthly(Path(env('SKILL_PARAM_ET_FILE')), date_col, env('SKILL_PARAM_ET_COL', 'pet_mm'), 'sum', 'ET')
    dS = {}
    if env('SKILL_PARAM_GRACE_FILE', '').strip():
        tws, _ = load_monthly(Path(env('SKILL_PARAM_GRACE_FILE')), date_col, env('SKILL_PARAM_GRACE_COL', 'tws_mm'), 'mean', 'GRACE')
        for k in sorted(tws):
            prev = (k[0] - 1, 12) if k[1] == 1 else (k[0], k[1] - 1)
            if prev in tws:
                dS[k] = tws[k] - tws[prev]

    keys = sorted(set(P) & set(Q) & (set(ET) if ET else set(P)) & (set(dS) if dS else set(P)))
    if not keys:
        fail("No months where all inputs overlap (after dropping months with < 90% daily coverage)")
    emit({"type": "progress", "message": f"{len(keys)} overlapping months, {keys[0][0]}-{keys[0][1]:02d} to {keys[-1][0]}-{keys[-1][1]:02d}"})

    rows = []
    for k in keys:
        residual = P[k] - Q[k] - ET.get(k, 0.0) - dS.get(k, 0.0)
        rows.append({'date': f"{k[0]:04d}-{k[1]:02d}-01", 'P_mm': round(P[k], 2), 'Q_mm': round(Q[k], 2),
                     'ET_mm': round(ET[k], 2) if ET else '', 'dS_mm': round(dS[k], 2) if dS else '',
                     'residual_mm': round(residual, 2)})

    # Water years (Oct-Sep) with all 12 months present
    wy_rows = defaultdict(list)
    for k, r in zip(keys, rows):
        wy_rows[k[0] + 1 if k[1] >= 10 else k[0]].append(r)
    annual = {}
    for wy, rs in sorted(wy_rows.items()):
        if len(rs) < 12:
            continue
        p = sum(r['P_mm'] for r in rs)
        q = sum(r['Q_mm'] for r in rs)
        res = sum(r['residual_mm'] for r in rs)
        annual[wy] = {'P_mm': round(p, 1), 'Q_mm': round(q, 1),
                      'ET_mm': round(sum(r['ET_mm'] for r in rs), 1) if ET else None,
                      'residual_mm': round(res, 1), 'runoff_ratio': round(q / p, 3) if p > 0 else None,
                      'residual_pct_of_P': round(100 * res / p, 1) if p > 0 else None}
    if not annual:
        fail("No complete water year (12 overlapping months) to summarise")

    n = len(annual)
    mean = lambda f: sum(a[f] for a in annual.values()) / n
    mean_p, mean_q, mean_res = mean('P_mm'), mean('Q_mm'), mean('residual_mm')

    out_dir.mkdir(parents=True, exist_ok=True)
    out_csv = out_dir / 'water_balance_monthly.csv'
    with open(out_csv, 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    out_json = out_dir / 'water_balance_annual.json'
    with open(out_json, 'w') as f:
        json.dump({str(k): v for k, v in annual.items()}, f, indent=2)

    residual_meaning = 'closure error P-ET-dS-Q' if ET else 'P-Q-dS (ET + closure error)'
    emit({
        "type": "complete",
        "output_file": str(out_csv),
        "outputs": [str(out_csv), str(out_json)],
        "input_timesteps": {"precip": p_step, "streamflow": q_step},
        "flow_units": flow_units,
        "basin_area_km2": area_km2,
        "overlap_months": len(rows),
        "complete_water_years": n,
        "water_years": [min(annual), max(annual)],
        "mean_annual": {"P_mm": round(mean_p, 1), "Q_mm": round(mean_q, 1),
                        "ET_mm": round(mean('ET_mm'), 1) if ET else None,
                        "residual_mm": round(mean_res, 1), "runoff_ratio": round(mean_q / mean_p, 3)},
        "residual_meaning": residual_meaning,
        "has_et": bool(ET),
        "has_storage": bool(dS),
        "claim_result": {
            "complete_water_years_ge_10": n >= 10,
            "runoff_ratio_physical": 0 < mean_q / mean_p < 1,
            **({"closure_lt_10pct": abs(mean_res) / mean_p < 0.10} if ET else {}),
        },
    })


if __name__ == '__main__':
    main()
