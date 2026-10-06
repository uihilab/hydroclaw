#!/usr/bin/env python3
"""
hydro-qaqc-streamflow/run.py
QA/QC a daily streamflow CSV.

Env vars:
  SKILL_PARAM_FILE         - path to input CSV
  SKILL_PARAM_DATE_COL     - date column (default: date)
  SKILL_PARAM_FLOW_COL     - flow column (default: flow_cfs)
  SKILL_PARAM_MAX_GAP_DAYS - max gap to interpolate (default: 7)
  SKILL_PARAM_OUTPUT_DIR   - output directory (default: Data/processed)
"""
import os, sys, json, csv, math
from pathlib import Path
from datetime import datetime, timedelta

def emit(obj): print(json.dumps(obj), flush=True)

def main():
    emit({"type": "start", "message": "Streamflow QA/QC starting"})
    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    flow_col = os.environ.get('SKILL_PARAM_FLOW_COL', 'flow_cfs')
    max_gap = int(os.environ.get('SKILL_PARAM_MAX_GAP_DAYS', '7'))
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Data/processed'))

    if not file_path.exists():
        emit({"type": "error", "message": f"File not found: {file_path}"}); sys.exit(1)

    # Load
    emit({"type": "progress", "message": f"Loading {file_path.name}"})
    rows = []
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        missing = [c for c in (date_col, flow_col) if c not in (reader.fieldnames or [])]
        if missing:
            emit({"type": "error", "message": f"Column(s) {missing} not in {file_path.name}; available: {reader.fieldnames}. Pass date_col/flow_col."}); sys.exit(1)
        for row in reader:
            try:
                d = datetime.strptime(row[date_col].strip()[:10], '%Y-%m-%d')
                v = float(row[flow_col]) if row[flow_col].strip() else float('nan')
                rows.append({'date': d, 'flow': v, 'flag': 'raw'})
            except Exception:
                pass

    if len(rows) < 2:
        emit({"type": "error", "message": f"Fewer than 2 valid rows parsed from {file_path.name}"}); sys.exit(1)

    rows.sort(key=lambda r: r['date'])
    record_years = (rows[-1]['date'] - rows[0]['date']).days / 365.25

    # Negative flow check
    neg_count = sum(1 for r in rows if not math.isnan(r['flow']) and r['flow'] < 0)
    for r in rows:
        if not math.isnan(r['flow']) and r['flow'] < 0:
            r['flow'] = float('nan')
            r['flag'] = 'negative_zeroed'

    # Gap detection
    gaps = []
    for i in range(1, len(rows)):
        delta = (rows[i]['date'] - rows[i-1]['date']).days
        if delta > 1:
            gaps.append({'start': str(rows[i-1]['date'].date()), 'end': str(rows[i]['date'].date()), 'days': delta - 1})

    # Fill short gaps by linear interpolation
    filled = 0
    for i in range(1, len(rows)):
        if math.isnan(rows[i]['flow']) and not math.isnan(rows[i-1]['flow']):
            # Find next non-NaN
            j = i + 1
            while j < len(rows) and math.isnan(rows[j]['flow']):
                j += 1
            gap_len = j - i
            if j < len(rows) and gap_len <= max_gap:
                v0, v1 = rows[i-1]['flow'], rows[j]['flow']
                for k in range(i, j):
                    frac = (k - i + 1) / (gap_len + 1)
                    rows[k]['flow'] = v0 + frac * (v1 - v0)
                    rows[k]['flag'] = 'interpolated'
                    filled += 1

    # Outlier detection (z-score > 4 on log-transformed flow)
    vals = [math.log(r['flow']) for r in rows if not math.isnan(r['flow']) and r['flow'] > 0]
    if vals:
        mean_log = sum(vals) / len(vals)
        std_log = math.sqrt(sum((v - mean_log)**2 for v in vals) / len(vals))
        outliers = 0
        for r in rows:
            if not math.isnan(r['flow']) and r['flow'] > 0:
                z = abs(math.log(r['flow']) - mean_log) / (std_log + 1e-9)
                if z > 4:
                    r['flag'] = r['flag'] + '+outlier' if r['flag'] != 'raw' else 'outlier'
                    outliers += 1

    total = len(rows)
    nan_count = sum(1 for r in rows if math.isnan(r['flow']))
    gap_fraction = nan_count / total

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = file_path.stem
    out_csv = out_dir / f"{stem}_qaqc.csv"
    with open(out_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['date', 'flow_cfs', 'qa_flag'])
        for r in rows:
            flow_str = f"{r['flow']:.4f}" if not math.isnan(r['flow']) else ''
            writer.writerow([r['date'].strftime('%Y-%m-%d'), flow_str, r['flag']])

    result = {
        "type": "complete",
        "input_file": str(file_path),
        "output_file": str(out_csv),
        "total_days": total,
        "record_years": round(record_years, 2),
        "negative_values_removed": neg_count,
        "gaps_detected": len(gaps),
        "gaps_filled": filled,
        "outliers_flagged": outliers,
        "gap_fraction": round(gap_fraction, 4),
        "min_flow": min((r['flow'] for r in rows if not math.isnan(r['flow'])), default=None),
        "max_flow": max((r['flow'] for r in rows if not math.isnan(r['flow'])), default=None),
        "claim_result": {
            "no_negative_flow": neg_count == 0,
            "gap_fraction_lt_05": gap_fraction < 0.5,
            "record_gt_10yr": record_years >= 10,
            "record_gt_20yr": record_years >= 20,
            "record_gt_30yr": record_years >= 30,
            "record_years": round(record_years, 2)
        }
    }
    emit(result)

if __name__ == '__main__':
    main()
