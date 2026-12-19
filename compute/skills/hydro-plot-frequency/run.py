#!/usr/bin/env python3
"""
hydro-plot-frequency/run.py
Flood frequency curve: fitted quantiles with confidence limits against return
period (log axis), with the annual peaks at their Weibull plotting positions.

Reads the two tables written by any frequency.flood.annual skill
(hydro-flood-frequency, hydro-r-lmom-ffa):
  SKILL_PARAM_TABLE_FILE  return_period_yr, flow_cfs, ci_low_cfs, ci_high_cfs (limits optional: drawn when every row has them)
  SKILL_PARAM_AMS_FILE    annual_peak_cfs, empirical_return_period_yr (optional)
  SKILL_PARAM_TITLE       default: Flood frequency curve
  SKILL_PARAM_LABEL       legend label for the fitted curve (default: Fitted distribution)
  SKILL_PARAM_OUTPUT_NAME default: flood_frequency_curve
  SKILL_PARAM_OUTPUT_DIR  default: Figures
"""
import os
import sys
import csv
import json
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def read_rows(path, needed, label, optional=()):
    """Numeric rows with the needed columns; optional columns are None where empty or absent
    (a method that computes no confidence limits leaves them blank)."""
    p = Path(path)
    if not p.is_file():
        fail(f"{label} not found: {p}")
    with open(p, newline='') as f:
        reader = csv.DictReader(f)
        missing = [c for c in needed if c not in (reader.fieldnames or [])]
        if missing:
            fail(f"{label} {p.name} lacks column(s) {missing}; is it a frequency.flood.annual output?")
        rows = []
        for r in reader:
            try:
                row = {c: float(r[c]) for c in needed}
            except (TypeError, ValueError):
                continue
            for c in optional:
                try:
                    row[c] = float(r[c]) if r.get(c) not in (None, '') else None
                except ValueError:
                    row[c] = None
            rows.append(row)
    if not rows:
        fail(f"No numeric rows in {p.name}")
    return rows


def main():
    emit({"type": "start", "message": "Frequency curve starting"})
    table = read_rows(os.environ.get('SKILL_PARAM_TABLE_FILE', ''),
                      ['return_period_yr', 'flow_cfs'], 'Frequency table', optional=('ci_low_cfs', 'ci_high_cfs'))
    ams_file = os.environ.get('SKILL_PARAM_AMS_FILE', '').strip()
    ams = read_rows(ams_file, ['annual_peak_cfs', 'empirical_return_period_yr'], 'Annual maxima') if ams_file else []
    title = os.environ.get('SKILL_PARAM_TITLE', 'Flood frequency curve')
    label = os.environ.get('SKILL_PARAM_LABEL', 'Fitted distribution')
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Figures'))
    out_name = os.environ.get('SKILL_PARAM_OUTPUT_NAME', 'flood_frequency_curve')

    apply_publication_style()
    import matplotlib.pyplot as plt

    table.sort(key=lambda r: r['return_period_yr'])
    T = [r['return_period_yr'] for r in table]
    fig, ax = plt.subplots(figsize=(7.5, 5.5))
    # Confidence band only when the method computed limits for every return period.
    if all(r['ci_low_cfs'] is not None and r['ci_high_cfs'] is not None for r in table):
        ax.fill_between(T, [r['ci_low_cfs'] for r in table], [r['ci_high_cfs'] for r in table],
                        color=PALETTE['blue_secondary'], alpha=0.25, linewidth=0, label='Confidence limits')
    ax.plot(T, [r['flow_cfs'] for r in table], color=PALETTE['blue_main'], linewidth=2.5, label=label)
    if ams:
        ax.scatter([r['empirical_return_period_yr'] for r in ams], [r['annual_peak_cfs'] for r in ams],
                   s=36, color=ROLE_COLORS['observation'], edgecolor='white', linewidth=0.6, zorder=3, label='Annual peaks (Weibull)')
    ax.set_xscale('log')
    ax.set_yscale('log')
    ax.set_xlabel('Return period (years)')
    ax.set_ylabel('Peak discharge (cfs)')
    ax.set_title(title)
    ticks = [t for t in (1, 2, 5, 10, 25, 50, 100, 200, 500) if min(T + [1]) <= t <= max(T)]
    ax.set_xticks(ticks)
    ax.set_xticklabels([str(t) for t in ticks])
    ax.legend(loc='upper left', frameon=False)

    out_dir.mkdir(parents=True, exist_ok=True)
    out_png = out_dir / f"{out_name}.png"
    written = finalize_figure(fig, out_png, formats=['png', 'pdf'])
    emit({"type": "complete", "output_file": str(out_png), "outputs": written, "points": len(ams),
          "claim_result": {"plot_created": True}})


if __name__ == '__main__':
    main()
