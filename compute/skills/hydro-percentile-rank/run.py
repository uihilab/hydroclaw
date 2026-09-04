#!/usr/bin/env python3
"""
hydro-percentile-rank/run.py

Ranks a current observed value against the full historical record.
Reports percentile, return period estimate, and status label.

Env vars:
  SKILL_PARAM_FILE           input CSV with historical timeseries
  SKILL_PARAM_VALUE_COL      value column (default: auto-detect first numeric)
  SKILL_PARAM_DATE_COL       date column (default: date)
  SKILL_PARAM_CURRENT_VALUE  the value to rank (required)
  SKILL_PARAM_CURRENT_DATE   date of current value (default: today)
  SKILL_PARAM_OUTPUT_DIR     output directory (default: Analysis/outputs)
"""
import os, sys, json, csv, math
from pathlib import Path
from datetime import date

def emit(obj): print(json.dumps(obj), flush=True)

STATUS_LABELS = [
    (10,  'critically_low',  '#ef4444'),
    (25,  'below_normal',    '#f97316'),
    (75,  'normal',          '#22c55e'),
    (90,  'above_normal',    '#0284c7'),
    (100, 'critically_high', '#ef4444'),
]

def get_status(pct):
    for threshold, label, color in STATUS_LABELS:
        if pct <= threshold:
            return label, color
    return 'critically_high', '#ef4444'

def return_period(pct, n):
    """Estimate return period from empirical plotting position."""
    p_exceed = max(0.001, min(0.999, pct / 100.0))
    return round(1.0 / p_exceed, 1)

def main():
    emit({"type": "start", "message": "Percentile rank computation starting"})

    file_path    = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col     = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    value_col    = os.environ.get('SKILL_PARAM_VALUE_COL', '')
    current_val_s = os.environ.get('SKILL_PARAM_CURRENT_VALUE', '')
    out_dir      = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not current_val_s:
        emit({"type": "error", "message": "SKILL_PARAM_CURRENT_VALUE is required"}); sys.exit(1)

    try:
        current_val = float(current_val_s)
    except ValueError:
        emit({"type": "error", "message": f"Cannot parse SKILL_PARAM_CURRENT_VALUE: {current_val_s}"}); sys.exit(1)

    if not file_path.exists():
        emit({"type": "error", "message": f"File not found: {file_path}"}); sys.exit(1)

    rows, header = [], []
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        for row in reader: rows.append(row)

    # Auto-detect value column
    if not value_col:
        for col in header:
            if col == date_col: continue
            for row in rows[:10]:
                val = row.get(col, '').strip()
                if val:
                    try: float(val); value_col = col; break
                    except: break
            if value_col: break

    if not value_col:
        emit({"type": "error", "message": "No numeric column found"}); sys.exit(1)

    data = []
    for row in rows:
        val_s = row.get(value_col, '').strip()
        if val_s:
            try: data.append(float(val_s))
            except: pass

    n = len(data)
    if n < 5:
        emit({"type": "error", "message": f"Need >= 5 data points, found {n}"}); sys.exit(1)

    emit({"type": "progress", "message": f"Ranking against {n} historical records of '{value_col}'"})

    data_sorted = sorted(data)
    mean_val = sum(data) / n
    std_val  = math.sqrt(sum((x - mean_val)**2 for x in data) / (n - 1)) if n > 1 else 0

    # Weibull plotting position: rank / (n+1)
    rank = sum(1 for x in data_sorted if x <= current_val)
    percentile = round(100.0 * rank / (n + 1), 1)
    percentile = max(0.1, min(99.9, percentile))

    # For low-flow context: exceedance probability (how often is it ABOVE this?)
    exceedance_pct = round(100.0 - percentile, 1)

    status, color = get_status(percentile)
    rp = return_period(percentile / 100.0, n)

    # Distribution stats (non-exceedance side — for flood: high values are rare)
    rp_high = return_period(1.0 - percentile/100.0, n)  # return period for flood (high flow)

    result = {
        "type": "complete",
        "value_col": value_col,
        "current_value": current_val,
        "percentile": percentile,
        "exceedance_pct": exceedance_pct,
        "status": status,
        "status_color": color,
        "n_historical": n,
        "historical_mean": round(mean_val, 4),
        "historical_std":  round(std_val, 4),
        "historical_min":  round(data_sorted[0], 4),
        "historical_max":  round(data_sorted[-1], 4),
        "return_period_yr": rp,
        "claim_result": {
            "n_historical": n,
            "status": status
        }
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    out_json = out_dir / f"{file_path.stem}_percentile.json"
    with open(out_json, 'w') as f:
        json.dump(result, f, indent=2)

    emit(result)

if __name__ == '__main__':
    main()
