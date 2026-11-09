#!/usr/bin/env python3
"""
hydro-plot-timeseries/run.py

Generates a publication-quality timeseries plot from one or more CSV inputs.

Env vars:
  SKILL_PARAM_FILES       JSON array of {file, label, col, color, axis}
                          OR a single file path string (simple mode)
  SKILL_PARAM_COL         value column for entries that don't set 'col' (required if a file has
                          more than one numeric column)
  SKILL_PARAM_TITLE       plot title
  SKILL_PARAM_YLABEL      left y-axis label (default: Value)
  SKILL_PARAM_Y2LABEL     right y-axis label (optional)
  SKILL_PARAM_DATE_COL    date column name (default: date)
  SKILL_PARAM_THRESHOLD   horizontal reference line value (optional)
  SKILL_PARAM_THRESHOLD_LABEL  label for threshold line (default: Threshold)
  SKILL_PARAM_OUTPUT_NAME output filename stem (default: timeseries_plot)
  SKILL_PARAM_OUTPUT_DIR  output directory (default: Figures)
  SKILL_PARAM_STYLE       color style: hydro|mono|drought (default: hydro)
"""
import os, sys, json, csv
from pathlib import Path
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
from hydro_style import apply_publication_style, finalize_figure, DEFAULT_COLORS, ROLE_COLORS, PALETTE, THRESHOLD_COLOR, color_for

def emit(obj): print(json.dumps(obj), flush=True)

# ── Color palettes: HydroClaw publication style (hydro_style.py, figures4papers
# conventions). A series spec may also give `role` (reference/evaluated/
# observation) or a known variable name to get its semantic color. ─────────
PALETTES = {
    'hydro':   DEFAULT_COLORS,
    'mono':    [PALETTE['neutral_dark'], PALETTE['neutral_mid'], PALETTE['neutral'], '#272727'],
    'drought': [PALETTE['blue_main'], PALETTE['red_strong'], PALETTE['teal'], PALETTE['violet']],
}

def parse_date(s):
    for fmt in ('%Y-%m-%d', '%Y/%m/%d', '%m/%d/%Y', '%Y-%m-%dT%H:%M:%S', '%Y-%m-%d %H:%M:%S'):
        try: return datetime.strptime(s[:len(fmt)+2], fmt)
        except: pass
    # Try just the first 10 chars
    try: return datetime.strptime(s[:10], '%Y-%m-%d')
    except: pass
    return None

def load_series(file_path, date_col, value_col):
    """Load a date+value series from CSV. Returns (dates, values) lists."""
    dates, values = [], []
    with open(file_path, newline='') as f:
        reader = csv.DictReader(f)
        for row in reader:
            d = parse_date(row.get(date_col, '').strip())
            val_s = row.get(value_col, '').strip()
            if d and val_s:
                try: dates.append(d); values.append(float(val_s))
                except: pass
    return dates, values

def main():
    emit({"type": "start", "message": "Timeseries plot generation starting"})

    # plans name the input by the capability (figure.timeseries: file); files is the skill's own name
    files_env    = os.environ.get('SKILL_PARAM_FILES', '') or os.environ.get('SKILL_PARAM_FILE', '')
    title        = os.environ.get('SKILL_PARAM_TITLE', 'Timeseries')
    ylabel       = os.environ.get('SKILL_PARAM_YLABEL', 'Value')
    y2label      = os.environ.get('SKILL_PARAM_Y2LABEL', '')
    date_col     = os.environ.get('SKILL_PARAM_DATE_COL', 'date')
    threshold_s  = os.environ.get('SKILL_PARAM_THRESHOLD', '')
    thr_label    = os.environ.get('SKILL_PARAM_THRESHOLD_LABEL', 'Threshold')
    out_name     = os.environ.get('SKILL_PARAM_OUTPUT_NAME', 'timeseries_plot')
    out_dir      = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Figures'))
    style        = os.environ.get('SKILL_PARAM_STYLE', 'hydro')
    default_col  = (os.environ.get('SKILL_PARAM_COL', '') or os.environ.get('SKILL_PARAM_VALUE_COL', '')
                    or os.environ.get('SKILL_PARAM_FLOW_COL', ''))

    # Parse files spec
    series_specs = []
    if files_env.strip().startswith('['):
        try:
            specs = json.loads(files_env)
            for s in specs:
                if isinstance(s, dict):
                    series_specs.append(s)
                elif isinstance(s, str):
                    series_specs.append({'file': s, 'label': Path(s).stem, 'col': None, 'axis': 1})
        except json.JSONDecodeError:
            series_specs.append({'file': files_env.strip(), 'label': Path(files_env.strip()).stem, 'col': None, 'axis': 1})
    elif files_env.strip():
        # Single file path
        series_specs.append({'file': files_env.strip(), 'label': Path(files_env.strip()).stem, 'col': None, 'axis': 1})
    else:
        emit({"type": "error", "message": "files (or file) is required"}); sys.exit(1)

    try:
        apply_publication_style()
        import matplotlib.pyplot as plt
        import matplotlib.dates as mdates
    except ImportError:
        emit({"type": "error", "message": "matplotlib is required: pip install matplotlib"}); sys.exit(1)

    palette = PALETTES.get(style, PALETTES['hydro'])
    fig, ax1 = plt.subplots(figsize=(12, 4.5))
    ax2 = ax1.twinx() if y2label else None

    all_dates = []
    plotted = 0

    for i, spec in enumerate(series_specs):
        fpath = Path(spec.get('file', ''))
        label = spec.get('label', fpath.stem)
        col   = spec.get('col') or default_col or None
        axis  = spec.get('axis', 1)
        color = spec.get('color') or (color_for(spec.get('col') or '', spec.get('role'), i) if spec.get('role') else palette[i % len(palette)])

        if not fpath.is_file():
            emit({"type": "error", "message": f"File not found: {fpath}"}); sys.exit(1)

        # Auto-detect the value column only when there is exactly one numeric column
        with open(fpath, newline='') as f:
            reader = csv.DictReader(f)
            cols = reader.fieldnames or []
            sample = {}
            for row in reader:
                for c in cols:
                    if c not in sample and (row.get(c) or '').strip():
                        sample[c] = row[c]
                if len(sample) == len(cols):
                    break
        if col and col not in cols and 'value' in cols and 'unit' in cols:
            col = 'value'   # long table from the observation fetches: the series is in value, its units in unit
        if col and col not in cols:
            emit({"type": "error", "message": f"Column '{col}' not in {fpath.name}; available: {cols}"}); sys.exit(1)
        if not col:
            numeric = []
            for c in cols:
                if c == date_col:
                    continue
                try:
                    float(sample.get(c) or '')
                    numeric.append(c)
                except ValueError:
                    pass
            if len(numeric) != 1:
                emit({"type": "error", "message": f"Set 'col' for {fpath.name}: numeric columns are {numeric}"}); sys.exit(1)
            col = numeric[0]
        if label == fpath.stem:
            label = f"{fpath.stem}: {col}"

        dates, values = load_series(fpath, date_col, col)
        if not dates:
            emit({"type": "error", "message": f"No valid ({date_col}, {col}) rows in {fpath.name}"}); sys.exit(1)

        all_dates.extend(dates)
        target_ax = ax1 if axis != 2 or ax2 is None else ax2
        target_ax.plot(dates, values, color=color, linewidth=2, label=label, alpha=0.95)
        plotted += 1
        emit({"type": "progress", "message": f"Plotted '{label}' ({len(dates)} points)"})

    if plotted == 0:
        emit({"type": "error", "message": "No series were successfully plotted"}); sys.exit(1)

    # Threshold line
    if threshold_s:
        try:
            thr = float(threshold_s)
            ax1.axhline(y=thr, color=THRESHOLD_COLOR, linestyle='--', linewidth=2, alpha=0.9, label=thr_label)
        except: pass

    # Styling
    ax1.set_xlabel('Date')
    ax1.set_ylabel(ylabel)
    if y2label and ax2: ax2.set_ylabel(y2label)
    ax1.set_title(title, pad=12)
    ax1.xaxis.set_major_formatter(mdates.DateFormatter('%Y-%m'))
    ax1.xaxis.set_major_locator(mdates.AutoDateLocator())
    plt.setp(ax1.xaxis.get_majorticklabels(), rotation=30, ha='right', fontsize=8)
    ax1.spines['top'].set_visible(False)
    ax1.spines['right'].set_visible(False if not y2label else True)

    # Combined legend
    handles, labels = ax1.get_legend_handles_labels()
    if ax2:
        h2, l2 = ax2.get_legend_handles_labels()
        handles.extend(h2); labels.extend(l2)
    if handles:
        ax1.legend(handles, labels, loc='best', frameon=False)

    plt.tight_layout(pad=1.5)

    out_dir.mkdir(parents=True, exist_ok=True)
    out_png = out_dir / f"{out_name}.png"
    written = finalize_figure(fig, out_png, formats=['png', 'pdf'])

    emit({"type": "progress", "message": f"Saved {out_png}"})

    result = {
        "type": "complete",
        "output_file": str(out_png),
        "outputs": written,
        "series_plotted": plotted,
        "claim_result": {"plot_created": True, "series_plotted": plotted}
    }
    emit(result)

if __name__ == '__main__':
    main()
