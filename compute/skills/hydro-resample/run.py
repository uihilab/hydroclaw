#!/usr/bin/env python3
"""
hydro-resample/run.py

Temporal resampling of any date+value CSV.
Converts daily/hourly/15-min data to monthly/annual/weekly aggregates.

Env vars:
  SKILL_PARAM_FILE         input CSV path
  SKILL_PARAM_DATE_COL     date column name (default: date)
  SKILL_PARAM_VALUE_COLS   comma-sep value column names (default: all numeric cols)
  SKILL_PARAM_SOURCE_FREQ  input frequency: daily|hourly|15min|monthly (default: daily)
  SKILL_PARAM_TARGET_FREQ  output frequency: monthly|annual|water_year|weekly|daily (default: monthly)
  SKILL_PARAM_MIN_COVERAGE for daily input, fraction of a period's days required (default 0.9)
  SKILL_PARAM_AGG          aggregation: sum|mean|max|min (default: sum for precip, mean for others)
  SKILL_PARAM_OUTPUT_DIR   output directory (default: Data/processed)
"""
import os, sys, json, csv, math
from pathlib import Path
from datetime import datetime, date
from collections import defaultdict

def emit(obj): print(json.dumps(obj), flush=True)

def parse_date(s):
    for fmt in ('%Y-%m-%d', '%Y/%m/%d', '%m/%d/%Y', '%d/%m/%Y', '%Y-%m-%dT%H:%M:%S', '%Y-%m-%d %H:%M:%S'):
        try: return datetime.strptime(s[:len(fmt.replace('%Y','0000').replace('%m','00').replace('%d','00').replace('%H','00').replace('%M','00').replace('%S','00'))], fmt)
        except: pass
    raise ValueError(f"Cannot parse date: {s}")

def period_key(dt, target_freq):
    if target_freq == 'monthly': return (dt.year, dt.month)
    if target_freq == 'annual':  return (dt.year,)
    if target_freq == 'water_year': return (dt.year + 1 if dt.month >= 10 else dt.year,)
    if target_freq == 'weekly':  iso = dt.isocalendar(); return (iso[0], iso[1])
    if target_freq == 'daily':   return (dt.year, dt.month, dt.day)
    return (dt.year, dt.month)

def period_label(key, target_freq):
    if target_freq == 'monthly': return f"{key[0]:04d}-{key[1]:02d}-01"
    if target_freq == 'annual':  return f"{key[0]:04d}-01-01"
    if target_freq == 'water_year': return f"{key[0]:04d}-09-30"  # labelled by the water year's last day
    if target_freq == 'weekly':  return f"{key[0]:04d}-W{key[1]:02d}"
    if target_freq == 'daily':   return f"{key[0]:04d}-{key[1]:02d}-{key[2]:02d}"
    return str(key)

def expected_days(key, target_freq):
    import calendar
    if target_freq == 'monthly': return calendar.monthrange(key[0], key[1])[1]
    if target_freq == 'annual': return 366 if calendar.isleap(key[0]) else 365
    if target_freq == 'water_year': return 366 if calendar.isleap(key[0]) else 365
    if target_freq == 'weekly': return 7
    return None

def aggregate(values, agg):
    vals = [v for v in values if v is not None and not math.isnan(v)]
    if not vals: return None
    if agg == 'sum':  return sum(vals)
    if agg == 'mean': return sum(vals) / len(vals)
    if agg == 'max':  return max(vals)
    if agg == 'min':  return min(vals)
    return sum(vals) / len(vals)

def main():
    emit({"type": "start", "message": "Temporal resampling starting"})

    file_path    = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col     = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    value_cols_s = os.environ.get('SKILL_PARAM_VALUE_COLS', '')
    target_freq  = os.environ.get('SKILL_PARAM_TARGET_FREQ', 'monthly').lower()
    agg          = os.environ.get('SKILL_PARAM_AGG', 'sum').lower()
    min_coverage = float(os.environ.get('SKILL_PARAM_MIN_COVERAGE', '0.9'))
    out_dir      = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Data/processed'))

    if not file_path.exists():
        emit({"type": "error", "message": f"File not found: {file_path}"}); sys.exit(1)

    # Load CSV
    rows = []
    header = []
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        for row in reader:
            rows.append(row)

    if date_col not in header:
        emit({"type": "error", "message": f"Date column '{date_col}' not found. Available: {header}"}); sys.exit(1)

    # Determine value columns
    if value_cols_s:
        value_cols = [c.strip() for c in value_cols_s.split(',') if c.strip() in header]
    else:
        # Auto-detect numeric columns
        value_cols = []
        for col in header:
            if col == date_col: continue
            # Try to parse first non-empty value
            for row in rows[:10]:
                val = row.get(col, '').strip()
                if val:
                    try: float(val); value_cols.append(col); break
                    except: break

    if not value_cols:
        emit({"type": "error", "message": "No numeric value columns found"}); sys.exit(1)

    emit({"type": "progress", "message": f"Resampling {len(rows)} rows → {target_freq} ({agg}) for columns: {value_cols}"})

    # Group by period
    groups = defaultdict(lambda: {col: [] for col in value_cols})
    parse_errors = 0
    for row in rows:
        try:
            dt = parse_date(row[date_col].strip())
        except:
            parse_errors += 1
            continue
        key = period_key(dt, target_freq)
        for col in value_cols:
            val_s = row.get(col, '').strip()
            if val_s:
                try: groups[key][col].append(float(val_s))
                except: pass

    day_keys = sorted({parse_date(r[date_col].strip()).date() for r in rows if r.get(date_col, '').strip()})
    daily_source = len(day_keys) > 2 and sorted((b - a).days for a, b in zip(day_keys, day_keys[1:]))[len(day_keys) // 2 - 1] == 1
    if parse_errors > 0:
        emit({"type": "progress", "message": f"Warning: {parse_errors} rows had unparseable dates"})

    # Aggregate
    sorted_keys = sorted(groups.keys())
    result_rows = []
    incomplete = 0
    for key in sorted_keys:
        label = period_label(key, target_freq)
        agg_row = {'date': label}
        need = expected_days(key, target_freq) if daily_source else None
        for col in value_cols:
            vals = groups[key][col]
            if need and len(vals) < min_coverage * need:
                agg_row[col] = ''
                incomplete += 1
                continue
            val = aggregate(vals, agg)
            agg_row[col] = f"{val:.6f}" if val is not None else ''
        if any(agg_row[c] != '' for c in value_cols):
            result_rows.append(agg_row)
    if not result_rows:
        emit({"type": "error", "message": f"No {target_freq} period has >= {min_coverage:.0%} of its days observed"}); sys.exit(1)
    if incomplete:
        emit({"type": "progress", "message": f"{incomplete} column-periods left blank for < {min_coverage:.0%} daily coverage"})

    # Write output
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = file_path.stem
    out_csv = out_dir / f"{stem}_{target_freq}.csv"
    with open(out_csv, 'w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=['date'] + value_cols)
        writer.writeheader()
        writer.writerows(result_rows)

    record_years = len(result_rows) / (12 if target_freq == 'monthly' else 1 if target_freq in ('annual', 'water_year') else 52 if target_freq == 'weekly' else 365)

    result = {
        "type": "complete",
        "input_file":   str(file_path),
        "output_file":  str(out_csv),
        "input_rows":   len(rows),
        "output_rows":  len(result_rows),
        "target_freq":  target_freq,
        "aggregation":  agg,
        "daily_source": daily_source,
        "min_coverage": min_coverage if daily_source else None,
        "incomplete_periods_blanked": incomplete,
        "value_cols":   value_cols,
        "record_years": round(record_years, 2),
        "claim_result": {
            "record_gt_1yr":  record_years >= 1,
            "record_gt_10yr": record_years >= 10,
            "record_gt_30yr": record_years >= 30,
        }
    }
    emit(result)

if __name__ == '__main__':
    main()
