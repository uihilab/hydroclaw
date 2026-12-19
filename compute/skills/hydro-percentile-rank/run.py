#!/usr/bin/env python3
"""
hydro-percentile-rank/run.py

Ranks a value against the historical record with the Weibull plotting
position, rank / (n + 1), and assigns the USGS WaterWatch class.

Comparison set (compare_to):
  same_day    values on the same calendar day in other years (USGS convention
              for daily streamflow; Feb 29 is compared with Feb 28)
  same_month  values in the same calendar month in other years
  all         the whole record
The default is same_day for daily series and all otherwise. The value being
ranked is excluded from its own comparison set.

An empirical return period is reported only for annual series, where one
value per year makes 1 / exceedance probability a recurrence interval.

Env vars:
  SKILL_PARAM_FILE           input CSV (date + value)
  SKILL_PARAM_VALUE_COL      value column (required when there is more than one numeric column)
  SKILL_PARAM_DATE_COL       date column (default: date)
  SKILL_PARAM_CURRENT_VALUE  value to rank (default: last value in the file)
  SKILL_PARAM_CURRENT_DATE   its date, YYYY-MM-DD (default: last date in the file)
  SKILL_PARAM_COMPARE_TO     same_day | same_month | all
  SKILL_PARAM_OUTPUT_DIR     output directory (default: Analysis/outputs)
"""
import os
import sys
import json
import csv
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / '_shared'))
from hydroclaw import value_columns  # noqa: E402
from datetime import datetime
from statistics import median

# USGS WaterWatch percentile classes (upper bounds, inclusive)
CLASSES = [(10, 'much_below_normal'), (24, 'below_normal'), (75, 'normal'), (90, 'above_normal'), (100, 'much_above_normal')]


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def classify(pct):
    return next(label for bound, label in CLASSES if pct <= bound)


def day_key(d):
    return (d.month, 28 if (d.month, d.day) == (2, 29) else d.day)


def main():
    emit({"type": "start", "message": "Percentile rank computation starting"})
    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    value_col = os.environ.get('SKILL_PARAM_VALUE_COL', '')
    current_val_s = os.environ.get('SKILL_PARAM_CURRENT_VALUE', '').strip()
    current_date_s = os.environ.get('SKILL_PARAM_CURRENT_DATE', '').strip()
    compare_to = os.environ.get('SKILL_PARAM_COMPARE_TO', '').strip()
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

    series = []
    for r in rows:
        try:
            series.append((datetime.strptime(r[date_col].strip()[:10], '%Y-%m-%d'), float(r[value_col])))
        except (ValueError, TypeError, AttributeError):
            continue
    series.sort()
    if len(series) < 5:
        fail(f"Need >= 5 valid ({date_col}, {value_col}) rows, parsed {len(series)}")

    step_days = median((b[0] - a[0]).days for a, b in zip(series, series[1:]))
    timestep = 'daily' if step_days < 1.5 else 'monthly' if 25 <= step_days <= 35 else 'annual' if step_days >= 300 else f"{step_days}-day"
    compare_to = compare_to or ('same_day' if timestep == 'daily' else 'all')
    if compare_to not in ('same_day', 'same_month', 'all'):
        fail(f"compare_to must be same_day, same_month or all, got '{compare_to}'")

    if current_date_s:
        try:
            current_date = datetime.strptime(current_date_s[:10], '%Y-%m-%d')
        except ValueError:
            fail(f"current_date must be YYYY-MM-DD, got '{current_date_s}'")
    else:
        current_date = series[-1][0]
    if current_val_s:
        try:
            current_val = float(current_val_s)
        except ValueError:
            fail(f"Cannot parse current_value: {current_val_s}")
    else:
        match = [v for d, v in series if d == current_date]
        if not match:
            fail(f"No value on {current_date:%Y-%m-%d} in {file_path.name}; pass current_value.")
        current_val = match[-1]

    others = [(d, v) for d, v in series if d != current_date]
    if compare_to == 'same_day':
        ref = [v for d, v in others if day_key(d) == day_key(current_date)]
    elif compare_to == 'same_month':
        ref = [v for d, v in others if d.month == current_date.month]
    else:
        ref = [v for _, v in others]
    n = len(ref)
    if n < 5:
        fail(f"Only {n} comparison values for compare_to={compare_to}; need >= 5 (a longer record or compare_to=all).")

    rank = sum(1 for v in ref if v <= current_val)
    percentile = 100.0 * rank / (n + 1)
    status = classify(percentile)
    ref_sorted = sorted(ref)
    emit({"type": "progress", "message": f"{current_val} on {current_date:%Y-%m-%d}: {percentile:.1f}th percentile of {n} ({compare_to})"})

    result = {
        "type": "complete",
        "value_col": value_col,
        "current_date": current_date.strftime('%Y-%m-%d'),
        "current_value": current_val,
        "timestep": timestep,
        "compare_to": compare_to,
        "n_compared": n,
        "percentile": round(percentile, 1),
        "status": status,
        "is_record_low": current_val < ref_sorted[0],
        "is_record_high": current_val > ref_sorted[-1],
        "comparison_stats": {
            "min": ref_sorted[0], "p10": ref_sorted[int(0.1 * (n - 1))], "median": median(ref_sorted),
            "p90": ref_sorted[int(0.9 * (n - 1))], "max": ref_sorted[-1],
        },
        "method": "Weibull plotting position rank/(n+1); USGS WaterWatch classes",
        "claim_result": {"n_compared_ge_30": n >= 30, "status": status},
    }
    if timestep == 'annual':
        exceed = 1 - rank / (n + 1)
        non_exceed = rank / (n + 1)
        result["empirical_return_period_yr"] = {
            "high": round(1 / exceed, 1) if exceed > 0 else None,
            "low": round(1 / non_exceed, 1) if non_exceed > 0 else None,
        }

    out_dir.mkdir(parents=True, exist_ok=True)
    out_json = out_dir / f"{file_path.stem}_percentile.json"
    with open(out_json, 'w') as f:
        json.dump(result, f, indent=2)
    result["output_file"] = str(out_json)
    emit(result)


if __name__ == '__main__':
    main()
