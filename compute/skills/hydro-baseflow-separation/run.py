#!/usr/bin/env python3
"""
hydro-baseflow-separation/run.py
Lyne-Hollick recursive digital filter for baseflow separation.
"""
import os, sys, json, csv, math
from pathlib import Path
from datetime import datetime

def emit(obj): print(json.dumps(obj), flush=True)

def lyne_hollick(flow, alpha=0.925, passes=3):
    """Apply Lyne-Hollick filter (forward + backward + forward = 3 passes)."""
    q = list(flow)
    n = len(q)
    bf = [0.0] * n

    def one_pass(q_in, forward=True):
        bf_pass = [0.0] * n
        idx = range(n) if forward else range(n-1, -1, -1)
        prev_q = None
        prev_bf = None
        for i in idx:
            if math.isnan(q_in[i]):
                bf_pass[i] = float('nan')
                prev_q = prev_bf = None
                continue
            if prev_q is None:
                bf_pass[i] = q_in[i]
            else:
                qt = alpha * prev_bf + (1 - alpha) / 2 * (q_in[i] + prev_q)
                bf_pass[i] = min(q_in[i], max(0.0, qt))
            prev_q = q_in[i]
            prev_bf = bf_pass[i]
        return bf_pass

    current = q[:]
    for p in range(passes):
        forward = (p % 2 == 0)
        current = one_pass(current, forward=forward)
    return current

def main():
    emit({"type": "start", "message": "Baseflow separation starting"})
    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    flow_col = os.environ.get('SKILL_PARAM_FLOW_COL', 'flow_cfs')
    alpha = float(os.environ.get('SKILL_PARAM_ALPHA', '0.925'))
    passes = int(os.environ.get('SKILL_PARAM_PASSES', '3'))
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not file_path.exists():
        emit({"type": "error", "message": f"File not found: {file_path}"}); sys.exit(1)

    rows = []
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        for row in reader:
            try:
                d = datetime.strptime(row[date_col].strip()[:10], '%Y-%m-%d')
                v = float(row.get(flow_col, row.get('flow_cfs', 'nan')))
                rows.append({'date': d, 'flow': max(0.0, v)})
            except Exception:
                pass

    rows.sort(key=lambda r: r['date'])
    emit({"type": "progress", "message": f"Loaded {len(rows)} days, applying alpha={alpha} filter ({passes} passes)"})

    flow_vals = [r['flow'] for r in rows]
    bf_vals = lyne_hollick(flow_vals, alpha=alpha, passes=passes)
    qf_vals = [max(0.0, f - b) for f, b in zip(flow_vals, bf_vals)]

    # Annual BFI
    annual = {}
    for i, row in enumerate(rows):
        yr = row['date'].year
        if yr not in annual:
            annual[yr] = {'bf': 0.0, 'q': 0.0}
        annual[yr]['bf'] += bf_vals[i] if not math.isnan(bf_vals[i]) else 0
        annual[yr]['q'] += flow_vals[i] if not math.isnan(flow_vals[i]) else 0

    annual_bfi = {yr: round(v['bf'] / v['q'], 4) if v['q'] > 0 else None for yr, v in sorted(annual.items())}
    valid_bfi = [v for v in annual_bfi.values() if v is not None]
    mean_bfi = sum(valid_bfi) / len(valid_bfi) if valid_bfi else 0.0
    record_years = len(rows) / 365.25

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = file_path.stem.replace('_qaqc', '')
    out_csv = out_dir / f"{stem}_baseflow.csv"

    with open(out_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['date', 'total_flow_cfs', 'baseflow_cfs', 'quickflow_cfs'])
        for i, row in enumerate(rows):
            writer.writerow([
                row['date'].strftime('%Y-%m-%d'),
                f"{flow_vals[i]:.4f}",
                f"{bf_vals[i]:.4f}" if not math.isnan(bf_vals[i]) else '',
                f"{qf_vals[i]:.4f}"
            ])

    result = {
        "type": "complete",
        "output_file": str(out_csv),
        "record_years": round(record_years, 2),
        "mean_bfi": round(mean_bfi, 4),
        "annual_bfi": annual_bfi,
        "alpha_used": alpha,
        "passes": passes,
        "bfi": round(mean_bfi, 4),
        "claim_result": {
            "bfi_in_range": 0.05 <= mean_bfi <= 0.95,
            "bfi": round(mean_bfi, 4),
            "record_years": round(record_years, 2),
            "record_gt_5yr": record_years >= 5
        }
    }
    emit(result)

if __name__ == '__main__':
    main()
