#!/usr/bin/env python3
"""
hydro-data-overview/run.py
What data a study used and how complete it is: every dataset folder under
Data/ (dataset.json, see server/utils/layout.js) with its record, sampling
interval, period, completeness, longest gap and version, as a table and a
coverage figure (one bar per dataset, gaps left blank).

Writes data_coverage.png and datasets.csv.

Params: datasets (paths of the fetched files, to wait for them; optional),
        output_dir, display_units
"""
import csv
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
import hydroclaw  # noqa: E402  (figure rules on save)
from hydroclaw import complete, fail  # noqa: E402
from hydro_style import apply_publication_style, finalize_figure, PALETTE  # noqa: E402

TIME_NAMES = ('date', 'datetime', 'time', 't', 'timestamp', 'date_time')


def load(file):
    df = pd.read_csv(file, low_memory=False)
    tcol = next((c for c in df.columns if c.lower() in TIME_NAMES), None)
    if tcol is None:
        for c in df.columns[:3]:
            parsed = pd.to_datetime(df[c], errors='coerce')
            if parsed.notna().mean() > 0.9:
                tcol = c
                break
    if tcol is None:
        return None
    t = pd.to_datetime(df[tcol], errors='coerce', utc=True).dt.tz_localize(None)
    num = [c for c in df.columns if c != tcol and pd.api.types.is_numeric_dtype(df[c])]
    v = df[num[0]] if num else pd.Series(1.0, index=df.index)
    s = pd.Series(v.values, index=t).dropna()
    return s[s.index.notna()].sort_index()


def describe(name, s, start, end):
    step = s.index.to_series().diff().dropna()
    interval = step.median() if len(step) else pd.Timedelta(days=1)
    span_start, span_end = (pd.Timestamp(start), pd.Timestamp(end) + pd.Timedelta(days=1) - interval) if start else (s.index.min(), s.index.max())
    expected = max(1, int((span_end - span_start) / interval) + 1)
    gaps = step[step > 1.5 * interval]
    longest = (gaps.max() - interval) if len(gaps) else pd.Timedelta(0)
    return {
        'interval': 'hourly' if interval <= pd.Timedelta(hours=1) else 'daily' if interval <= pd.Timedelta(days=1) else f"{interval.days} d",
        'first': s.index.min().date().isoformat(), 'last': s.index.max().date().isoformat(), 'records': int(len(s)),
        'completeness_pct': round(100 * min(1.0, len(s) / expected), 1), 'longest_gap_days': round(longest / pd.Timedelta(days=1), 1),
    }


def label_of(doc):
    req = doc.get('request') or {}
    place = req.get('station') or req.get('site') or req.get('huc') or doc.get('id', '')
    what = req.get('product') or req.get('variable') or (doc.get('source') or '').replace('fetch.', '')
    return f"{place} {str(what).replace('_', ' ')}".strip()


def main():
    brief = json.loads(Path('workflow_brief.json').read_text(encoding='utf-8')) if Path('workflow_brief.json').exists() else {}
    period = (brief.get('scope') or {}).get('period') or {}
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR') or 'Analysis/study/data_overview')
    out_dir.mkdir(parents=True, exist_ok=True)
    rows, series = [], []
    for meta in sorted(Path('Data').glob('*/dataset.json')):
        doc = json.loads(meta.read_text(encoding='utf-8'))
        ver = next((v for v in doc.get('versions', []) if v.get('version') == doc.get('current')), None)
        files = [meta.parent / n for n in (ver or {}).get('files', {}) if n.lower().endswith('.csv')] or sorted(meta.parent.glob('*.csv'))
        if not files:
            continue
        s = load(files[0])
        if s is None or s.empty:
            continue
        d = describe(doc.get('id'), s, period.get('start'), period.get('end'))
        used = sorted({u['question'] for u in doc.get('usedBy', [])})
        # Grouped by the question that uses it (shared datasets under the first).
        label = f"{used[0].upper()}  {label_of(doc)}" if used else label_of(doc)
        rows.append({'dataset': doc.get('id'), 'label': label, 'source': doc.get('source'), **d,
                     'version': doc.get('current'), 'retrieved': (ver or {}).get('retrievedAt', '')[:10], 'questions': ', '.join(used)})
        series.append((label, s))
    if not rows:
        fail('No datasets with data files under Data/ yet; run the questions that fetch them first')
    order = sorted(range(len(rows)), key=lambda i: rows[i]['label'])
    rows, series = [rows[i] for i in order], [series[i] for i in order]

    import matplotlib.pyplot as plt
    import matplotlib.dates as mdates
    apply_publication_style(font_size=11, axes_linewidth=1.0)
    fig, ax = plt.subplots(figsize=(10, 0.45 * len(series) + 1.6))
    for i, (_, s) in enumerate(series):
        day = s.resample('D').count() > 0
        runs, start = [], None
        for t, ok in day.items():
            if ok and start is None:
                start = t
            if not ok and start is not None:
                runs.append((start, t))
                start = None
        if start is not None:
            runs.append((start, day.index[-1] + pd.Timedelta(days=1)))
        ax.broken_barh([(mdates.date2num(a), mdates.date2num(b) - mdates.date2num(a)) for a, b in runs], (i - 0.35, 0.7),
                       facecolor=PALETTE['blue_main'], edgecolor='none')
    ax.set_yticks(range(len(series)))
    ax.set_yticklabels([n for n, _ in series])
    ax.invert_yaxis()
    ax.xaxis_date()
    ax.xaxis.set_major_locator(mdates.YearLocator(base=5))
    ax.xaxis.set_major_formatter(mdates.DateFormatter('%Y'))
    if period.get('start'):
        ax.set_xlim(mdates.datestr2num(period['start']), mdates.datestr2num(period['end']) + 1)
    lo = min(mdates.date2num(s.index.min()) for _, s in series)
    hi = max(mdates.date2num(s.index.max()) for _, s in series)
    x0, x1 = ax.get_xlim()
    ax.set_xlim(min(x0, lo), max(x1, hi + 1))
    ax.set_ylim(len(series) - 0.5, -0.5)
    fig_path = out_dir / 'data_coverage.png'
    finalize_figure(fig, fig_path, pad=0.6)

    cols = ['dataset', 'label', 'source', 'interval', 'first', 'last', 'records', 'completeness_pct', 'longest_gap_days', 'version', 'retrieved', 'questions']
    table = out_dir / 'datasets.csv'
    with open(table, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
    complete({
        'output_file': str(fig_path).replace('\\', '/'), 'outputs': [str(fig_path).replace('\\', '/'), str(table).replace('\\', '/')],
        'n_datasets': len(rows), 'min_completeness_pct': min(r['completeness_pct'] for r in rows),
        'tables': [{'name': 'Datasets', 'columns': cols[1:], 'rows': [[r[c] for c in cols[1:]] for r in rows]}],
    })


if __name__ == '__main__':
    try:
        main()
    except hydroclaw._Done:
        pass
