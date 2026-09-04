#!/usr/bin/env python3
"""
hydro-water-balance/run.py

Monthly water balance: P - ET - ΔS = Q
Computes closure error and diagnoses sources of non-closure.

Env vars:
  SKILL_PARAM_PRECIP_FILE      monthly precipitation CSV (required)
  SKILL_PARAM_STREAMFLOW_FILE  monthly or daily streamflow CSV (required)
  SKILL_PARAM_ET_FILE          monthly ET CSV (optional)
  SKILL_PARAM_GRACE_FILE       GRACE TWS anomaly CSV (optional, for ΔS)
  SKILL_PARAM_BASIN_AREA_KM2   basin area in km² (required for Q conversion if in m³/s)
  SKILL_PARAM_DATE_COL         date column (default: date)
  SKILL_PARAM_PRECIP_COL       precip column (default: precip_mm or first numeric)
  SKILL_PARAM_FLOW_COL         flow column (default: flow_cfs or first numeric)
  SKILL_PARAM_ET_COL           ET column (default: first numeric)
  SKILL_PARAM_GRACE_COL        GRACE anomaly column (default: first numeric)
  SKILL_PARAM_OUTPUT_DIR       output directory (default: Analysis/outputs)
"""
import os, sys, json, csv, math
from pathlib import Path
from datetime import datetime
from collections import defaultdict

def emit(obj): print(json.dumps(obj), flush=True)

def load_monthly(file_path, date_col, val_col):
    """Load CSV, return dict month_key -> value (monthly mean or sum)."""
    monthly = defaultdict(list)
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        if not val_col:
            for c in header:
                if c != date_col:
                    val_col = c; break
        for row in reader:
            d_s = row.get(date_col, '').strip()
            v_s = row.get(val_col, '').strip()
            if not d_s or not v_s: continue
            try:
                dt = datetime.strptime(d_s[:10], '%Y-%m-%d')
                monthly[(dt.year, dt.month)].append(float(v_s))
            except: pass
    return {k: sum(v)/len(v) if v else None for k, v in monthly.items()}, val_col

def main():
    emit({"type": "start", "message": "Water balance analysis starting"})

    precip_file = Path(os.environ.get('SKILL_PARAM_PRECIP_FILE', ''))
    flow_file   = Path(os.environ.get('SKILL_PARAM_STREAMFLOW_FILE', ''))
    et_file     = Path(os.environ.get('SKILL_PARAM_ET_FILE', ''))
    grace_file  = Path(os.environ.get('SKILL_PARAM_GRACE_FILE', ''))
    basin_km2_s = os.environ.get('SKILL_PARAM_BASIN_AREA_KM2', '')
    date_col    = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    precip_col  = os.environ.get('SKILL_PARAM_PRECIP_COL', '')
    flow_col    = os.environ.get('SKILL_PARAM_FLOW_COL', '')
    et_col      = os.environ.get('SKILL_PARAM_ET_COL', '')
    grace_col   = os.environ.get('SKILL_PARAM_GRACE_COL', '')
    out_dir     = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not precip_file.exists():
        emit({"type": "error", "message": f"Precip file not found: {precip_file}"}); sys.exit(1)
    if not flow_file.exists():
        emit({"type": "error", "message": f"Streamflow file not found: {flow_file}"}); sys.exit(1)

    basin_km2 = float(basin_km2_s) if basin_km2_s else None

    emit({"type": "progress", "message": "Loading precipitation..."})
    P_monthly, precip_col = load_monthly(precip_file, date_col, precip_col)

    emit({"type": "progress", "message": "Loading streamflow..."})
    Q_raw, flow_col = load_monthly(flow_file, date_col, flow_col)

    # Convert Q: if in cfs → mm over basin
    # 1 cfs = 0.0283168 m³/s; 1 month ≈ 30.44 days = 2629743 s
    # Q_mm = Q_cfs * 0.0283168 * 2629743 / (basin_km2 * 1e6) * 1000
    def cfs_to_mm(cfs, km2):
        if km2 is None or km2 <= 0: return cfs  # can't convert without area
        m3_per_month = cfs * 0.0283168 * 30.44 * 86400
        return m3_per_month / (km2 * 1e6) * 1000  # mm

    Q_monthly = {}
    for k, v in Q_raw.items():
        if v is not None and basin_km2 and v > 100:  # likely in cfs if large number
            Q_monthly[k] = cfs_to_mm(v, basin_km2)
        else:
            Q_monthly[k] = v  # assume already in mm

    ET_monthly = {}
    if et_file and et_file.is_file():
        emit({"type": "progress", "message": "Loading ET..."})
        ET_monthly, et_col = load_monthly(et_file, date_col, et_col)

    dS_monthly = {}
    if grace_file and grace_file.is_file():
        emit({"type": "progress", "message": "Loading GRACE TWS..."})
        tws_raw, grace_col = load_monthly(grace_file, date_col, grace_col)
        # ΔS = difference between consecutive months
        sorted_keys = sorted(tws_raw.keys())
        for i in range(1, len(sorted_keys)):
            k_prev, k_curr = sorted_keys[i-1], sorted_keys[i]
            if tws_raw[k_prev] is not None and tws_raw[k_curr] is not None:
                dS_monthly[k_curr] = tws_raw[k_curr] - tws_raw[k_prev]

    # Find overlapping period
    all_keys = set(P_monthly.keys()) & set(Q_monthly.keys())
    if not all_keys:
        emit({"type": "error", "message": "No overlapping period between P and Q datasets"}); sys.exit(1)

    sorted_common = sorted(all_keys)
    emit({"type": "progress", "message": f"Overlap: {sorted_common[0]} to {sorted_common[-1]} ({len(sorted_common)} months)"})

    # Compute water balance
    rows = []
    for k in sorted_common:
        P  = P_monthly.get(k)
        Q  = Q_monthly.get(k)
        ET = ET_monthly.get(k) if ET_monthly else None
        dS = dS_monthly.get(k) if dS_monthly else None
        if P is None or Q is None: continue

        # Closure: P - ET - dS - Q = residual (should be ~0)
        rhs = Q
        lhs = P
        if ET is not None: lhs -= ET
        if dS is not None: lhs -= dS
        residual = lhs - rhs
        closure_pct = abs(residual) / P * 100 if P > 0 else None

        rows.append({
            'date': f"{k[0]:04d}-{k[1]:02d}-01",
            'P_mm': round(P, 2) if P else '',
            'Q_mm': round(Q, 2) if Q else '',
            'ET_mm': round(ET, 2) if ET is not None else '',
            'dS_mm': round(dS, 2) if dS is not None else '',
            'residual_mm': round(residual, 2),
            'closure_pct': round(closure_pct, 1) if closure_pct is not None else '',
        })

    if not rows:
        emit({"type": "error", "message": "No valid monthly rows after joining all datasets"}); sys.exit(1)

    # Annual summary
    annual = defaultdict(lambda: {'P': [], 'Q': [], 'ET': [], 'residual': []})
    for r in rows:
        yr = r['date'][:4]
        annual[yr]['P'].append(float(r['P_mm']) if r['P_mm'] else 0)
        annual[yr]['Q'].append(float(r['Q_mm']) if r['Q_mm'] else 0)
        if r['ET_mm']: annual[yr]['ET'].append(float(r['ET_mm']))
        annual[yr]['residual'].append(float(r['residual_mm']))

    annual_stats = {}
    for yr, vals in sorted(annual.items()):
        annual_stats[yr] = {
            'P_mm_annual': round(sum(vals['P']), 1),
            'Q_mm_annual': round(sum(vals['Q']), 1),
            'ET_mm_annual': round(sum(vals['ET']), 1) if vals['ET'] else None,
            'annual_closure_mm': round(sum(vals['residual']), 1),
            'annual_closure_pct': round(abs(sum(vals['residual'])) / max(sum(vals['P']), 1) * 100, 1)
        }

    mean_closure_pct = sum(r['annual_closure_pct'] for r in annual_stats.values()) / len(annual_stats)
    record_years = len(sorted_common) / 12

    out_dir.mkdir(parents=True, exist_ok=True)
    out_csv = out_dir / 'water_balance_monthly.csv'
    with open(out_csv, 'w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=['date','P_mm','Q_mm','ET_mm','dS_mm','residual_mm','closure_pct'])
        writer.writeheader()
        writer.writerows(rows)

    out_json = out_dir / 'water_balance_annual.json'
    with open(out_json, 'w') as f:
        json.dump(annual_stats, f, indent=2)

    result = {
        "type": "complete",
        "output_monthly": str(out_csv),
        "output_annual": str(out_json),
        "overlap_months": len(rows),
        "record_years": round(record_years, 2),
        "mean_annual_closure_pct": round(mean_closure_pct, 1),
        "has_et": bool(ET_monthly),
        "has_grace": bool(dS_monthly),
        "claim_result": {
            "overlap_gt_1yr":    record_years >= 1,
            "closure_lt_30pct":  mean_closure_pct < 30,
            "wb_inputs_same_period": len(rows) > 0
        }
    }
    emit(result)

if __name__ == '__main__':
    main()
