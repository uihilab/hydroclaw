#!/usr/bin/env python3
"""
hydro-baseflow-separation/run.py
Lyne-Hollick recursive digital filter (Lyne & Hollick 1979; Nathan & McMahon
1990) as standardised by Ladson et al. (2013): quickflow filter
    qf_t = a*qf_{t-1} + (1+a)/2 * (Q_t - Q_{t-1}),  0 <= qf_t <= Q_t
applied forward, backward, forward (passes=3), each pass filtering the
previous pass's baseflow, with the series padded by reflecting `pad` values at
both ends to suppress warm-up bias. Gaps split the series into segments that
are filtered independently.

BFI is reported as total baseflow / total flow over the record, and per water
year (Oct-Sep) for complete years.

Env params:
  SKILL_PARAM_FILE        daily streamflow CSV (required)
  SKILL_PARAM_DATE_COL    default: date
  SKILL_PARAM_FLOW_COL    default: flow_cfs
  SKILL_PARAM_ALPHA       filter parameter, default 0.925
  SKILL_PARAM_PASSES      odd number of passes, default 3
  SKILL_PARAM_PAD         reflected values at each end, default 30
  SKILL_PARAM_OUTPUT_DIR  default: Analysis/outputs
"""
import os
import sys
import json
import csv
import math
from pathlib import Path
from datetime import datetime, timedelta

import numpy as np

MIN_DAYS = 365
MIN_DAYS_PER_WY = 330


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def lh_pass(q, alpha):
    qf = np.zeros_like(q)
    qf[0] = 0.0  # baseflow starts at total flow
    for t in range(1, q.size):
        qf[t] = alpha * qf[t - 1] + (1 + alpha) / 2 * (q[t] - q[t - 1])
        qf[t] = min(max(qf[t], 0.0), q[t])
    return q - qf


def lyne_hollick(q, alpha, passes, pad):
    pad = min(pad, q.size - 1)
    padded = np.concatenate([q[pad:0:-1], q, q[-2:-pad - 2:-1]]) if pad > 0 else q.copy()
    bf = padded
    for p in range(passes):
        bf = lh_pass(bf, alpha) if p % 2 == 0 else lh_pass(bf[::-1], alpha)[::-1]
    return bf[pad:pad + q.size] if pad > 0 else bf


def main():
    emit({"type": "start", "message": "Baseflow separation starting"})
    file_path = Path(os.environ.get('SKILL_PARAM_FILE', ''))
    date_col = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    flow_col = os.environ.get('SKILL_PARAM_FLOW_COL', 'flow_cfs')
    alpha = float(os.environ.get('SKILL_PARAM_ALPHA', '0.925'))
    passes = int(os.environ.get('SKILL_PARAM_PASSES', '3'))
    pad = int(os.environ.get('SKILL_PARAM_PAD', '30'))
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Analysis/outputs'))

    if not 0 < alpha < 1:
        fail(f"alpha must be between 0 and 1, got {alpha}")
    if passes < 1 or passes % 2 == 0:
        fail(f"passes must be odd (forward passes last), got {passes}")
    if not file_path.is_file():
        fail(f"File not found: {file_path}")

    flows = {}
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        missing = [c for c in (date_col, flow_col) if c not in (reader.fieldnames or [])]
        if missing:
            fail(f"Column(s) {missing} not in {file_path.name}; available: {reader.fieldnames}. Pass date_col/flow_col.")
        for row in reader:
            try:
                d = datetime.strptime(row[date_col].strip()[:10], '%Y-%m-%d').date()
                v = float(row[flow_col])
            except (ValueError, TypeError, AttributeError):
                continue
            if math.isfinite(v) and v >= 0:
                flows[d] = v
    if len(flows) < MIN_DAYS:
        fail(f"Need >= {MIN_DAYS} valid daily flows, parsed {len(flows)} from {file_path.name}")

    first, last = min(flows), max(flows)
    days = [first + timedelta(days=i) for i in range((last - first).days + 1)]
    q = np.array([flows.get(d, np.nan) for d in days])
    bf = np.full(q.size, np.nan)

    # Filter each contiguous run of observed days separately
    valid = ~np.isnan(q)
    edges = np.flatnonzero(np.diff(np.concatenate([[0], valid.astype(int), [0]])))
    segments = list(zip(edges[::2], edges[1::2]))
    for a, b in segments:
        if b - a >= 2:
            bf[a:b] = lyne_hollick(q[a:b], alpha, passes, pad)
    emit({"type": "progress", "message": f"{int(valid.sum())} days in {len(segments)} segment(s), alpha={alpha}, {passes} passes"})

    ok = ~np.isnan(bf)
    bfi = float(bf[ok].sum() / q[ok].sum()) if q[ok].sum() > 0 else None

    annual = {}
    for i, d in enumerate(days):
        if ok[i]:
            wy = d.year + 1 if d.month >= 10 else d.year
            a = annual.setdefault(wy, [0, 0.0, 0.0])
            a[0] += 1
            a[1] += bf[i]
            a[2] += q[i]
    annual_bfi = {wy: round(b / t, 4) for wy, (n, b, t) in sorted(annual.items()) if n >= MIN_DAYS_PER_WY and t > 0}

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = file_path.stem.replace('_qaqc', '')
    out_csv = out_dir / f"{stem}_baseflow.csv"
    with open(out_csv, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['date', 'total_flow_cfs', 'baseflow_cfs', 'quickflow_cfs'])
        for i, d in enumerate(days):
            if ok[i]:
                writer.writerow([d.isoformat(), f"{q[i]:.4f}", f"{bf[i]:.4f}", f"{q[i] - bf[i]:.4f}"])

    record_years = int(ok.sum()) / 365.25
    emit({
        "type": "complete",
        "method": "Lyne-Hollick filter, Ladson et al. (2013) reflection padding",
        "output_file": str(out_csv),
        "period": [first.isoformat(), last.isoformat()],
        "n_days": int(ok.sum()),
        "gap_days": int((~valid).sum()),
        "segments": len(segments),
        "record_years": round(record_years, 2),
        "bfi": round(bfi, 4) if bfi is not None else None,
        "annual_bfi_water_year": annual_bfi,
        "alpha": alpha,
        "passes": passes,
        "pad": pad,
        "claim_result": {
            "bfi_in_range": bfi is not None and 0.05 <= bfi <= 0.95,
            "bfi": round(bfi, 4) if bfi is not None else None,
            "record_years": round(record_years, 2),
            "record_gt_5yr": record_years >= 5,
        },
    })


if __name__ == '__main__':
    main()
