#!/usr/bin/env python3
"""
hydro-plot-compare/run.py
Figures that compare a study's places, drawn from the CSVs its per-place
steps wrote, as a recipe's `figure` spec describes them. No script per study:
the recipe names the columns (aliases allowed) and the skill draws them in the
publication style, in the study's units, under the figure rules.

Params:
  figure   {name, layout, panels}
    layout "per_place": one panel per place on shared axes (panels[0] is drawn for each place)
           "panels":    each panel drawn once, every place in it in its own colour
    panel  {title?, x: axis, y: axis, layers: [layer]}
    axis   {label, quantity? (units.py), unit? (literal), scale? 'log', kind? 'date'|'month'}
    layer  {input, kind, x, y, lo?, hi?, label?, color?, where?, q?, color_by?, filled_if?}
      input  the param holding the step's files: [{question, places, value: file}]
      kind   line (lo/hi draw a 95% band) | points | bars | quantile (x or y lines at q) | timeline
      x, y   column name or list of aliases; '@return_period' (Weibull plotting
             position of y) and '@month' (month of a date column) are derived
  <inputs> the lists named by the layers (bound by the plan from the questions)
  output_dir, display_units

Writes <name>.png and <name>.csv (every value drawn, per place and layer).
"""
import csv
import json
import os
import re
import sys
from math import ceil
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
import hydroclaw  # noqa: E402  (figure rules on save)
from hydroclaw import complete, fail  # noqa: E402
from hydro_style import apply_publication_style, finalize_figure, PALETTE, DEFAULT_COLORS  # noqa: E402
from units import show, to_si, unit  # noqa: E402

import matplotlib.pyplot as plt  # noqa: E402
import matplotlib.dates as mdates  # noqa: E402
from matplotlib.lines import Line2D  # noqa: E402

# Column suffix -> (quantity, unit system), so values convert whatever a script named them.
SUFFIX_UNITS = [(r'_(m3s|cms|m3_s)$', 'discharge', 'si'), (r'_cfs$', 'discharge', 'us'),
                (r'_m$', 'length', 'si'), (r'_ft$', 'length', 'us'), (r'_km$', 'distance', 'si'), (r'_mi$', 'distance', 'us')]
MONTHS = 'JFMAMJJASOND'
# Values of a `filled_if` column that mean "none".
NONE = {'', 'nan', 'none', 'null', '-', 'unattributed', 'no'}


def payload():
    try:
        return json.loads(os.environ.get('SKILL_PAYLOAD') or '{}')
    except json.JSONDecodeError:
        fail('SKILL_PAYLOAD is not JSON')


def aliases(v):
    return [] if v is None else [v] if isinstance(v, str) else list(v)


def place_names():
    """id -> name from the scope's domains, else the study map's table."""
    names = {}
    brief = Path('workflow_brief.json')
    if brief.exists():
        scope = json.loads(brief.read_text(encoding='utf-8')).get('scope') or {}
        for d in scope.get('domains') or []:
            for k in ('site', 'station', 'id'):
                if d.get(k):
                    names[str(d[k])] = d.get('name') or d[k]
    for f in Path('Analysis').glob('*/study_map/places.csv'):
        for r in csv.DictReader(open(f, encoding='utf-8')):
            names.setdefault(r['id'], r['name'])
    return names


def looked_up(pid):
    """A tide station's or gage's name from the same services the study map uses,
    for figures drawn before the map has written its table."""
    import requests
    try:
        if re.fullmatch(r'\d{7}', pid):
            r = requests.get(f'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{pid}.json', timeout=30)
            return r.json()['stations'][0]['name']
        r = requests.get(f'https://api.water.usgs.gov/nldi/linked-data/nwissite/USGS-{pid}', timeout=30)
        return r.json()['features'][0]['properties']['name']
    except Exception:
        return None


def place_of(entry, names):
    places = [str(p) for p in entry.get('places') or []]
    for p in places:
        if p in names:
            return names[p]
    for p in places:
        if (n := looked_up(p)):
            names[p] = n
            return n
    return (places or [entry.get('question')])[0]


def pick(df, cols):
    return next((c for c in aliases(cols) if c in df.columns), None)


def table_for(value, layer):
    """The step's CSV with the layer's columns: of the file named and the CSVs beside it, the
    one with the most rows (a summary table, e.g. a correlation matrix, can share column names)."""
    p = Path(str(value))
    cands = ([p] if p.suffix.lower() == '.csv' else []) + sorted((p if p.is_dir() else p.parent).glob('*.csv'))
    need = [layer[k] for k in ('x', 'y') if layer.get(k) and not str(layer[k]).startswith('@')]
    best = None
    for c in dict.fromkeys(cands):
        if not c.exists():
            continue
        df = pd.read_csv(c, low_memory=False)
        df.columns = [str(x).strip() for x in df.columns]
        if all(pick(df, n) for n in need) and (best is None or len(df) > len(best[0])):
            best = (df, c)
    return best or (None, None)


def values(df, col, axis):
    """A column in the axis' units (converted by its name's suffix), dates as datetimes."""
    s = df[col]
    if axis.get('kind') == 'date':
        return pd.to_datetime(s, errors='coerce', utc=True).dt.tz_localize(None)
    s = pd.to_numeric(s, errors='coerce')
    q = axis.get('quantity')
    if q:
        base = 'length' if q in ('elevation', 'water_level') else q
        frm = next((sys_ for pat, qq, sys_ in SUFFIX_UNITS if qq == base and re.search(pat, col)), 'si')
        s = show(to_si(s, q, frm), q)
    return s


def axis_label(axis):
    if axis.get('quantity'):
        return f"{axis['label']} ({unit(axis['quantity'])})"
    return f"{axis['label']} ({axis['unit']})" if axis.get('unit') else axis['label']


def series(df, layer, panel):
    """x, y, lo, hi of one layer for one place (None where the layer has none)."""
    if layer.get('where'):
        for k, v in layer['where'].items():
            df = df[df[k].astype(str).isin([str(x) for x in aliases(v)])]
    ycol = pick(df, layer.get('y'))
    y = values(df, ycol, panel['y']) if ycol else None
    xs = layer.get('x')
    if xs == '@return_period':
        y = y.dropna().sort_values(ascending=False).reset_index(drop=True)
        x = (len(y) + 1) / (np.arange(len(y)) + 1.0)
    elif xs == '@month':
        dcol = pick(df, layer.get('date', ['date']))
        x = pd.to_datetime(df[dcol], errors='coerce').dt.month
    else:
        x = values(df, pick(df, xs), panel['x'])
    band = [values(df, pick(df, layer.get(k)), panel['y']) if pick(df, layer.get(k)) else None for k in ('lo', 'hi')]
    return df, x, y, band[0], band[1]


def draw(ax, layer, panel, df, color, label, rows, place, slot=(0, 1)):
    if layer['kind'] == 'quantile':
        col = pick(df, layer.get('y') or layer.get('x'))
        axis = panel['y'] if layer.get('y') else panel['x']
        v = values(df, col, axis).dropna()
        for q, ls in zip(layer.get('q', [0.95]), ['--', ':', '-.']):
            t = float(v.quantile(q))
            (ax.axhline if layer.get('y') else ax.axvline)(t, color=PALETTE['neutral_mid'], lw=1.5, ls=ls)
            rows.append([place, f"{layer.get('label') or 'percentile'} {int(round(q * 100))}", '', t, '', ''])
        return
    df, x, y, lo, hi = series(df, layer, panel)
    if x is None or y is None:
        return
    if layer['kind'] == 'line':
        order = np.argsort(np.asarray(x))
        xa, ya = np.asarray(x)[order], np.asarray(y)[order]
        if lo is not None and hi is not None:
            ax.fill_between(xa, np.asarray(lo)[order], np.asarray(hi)[order], color=color, alpha=0.18, lw=0)
        ax.plot(xa, ya, color=color, lw=2.2, label=label)
    elif layer['kind'] == 'points':
        ax.scatter(x, y, s=layer.get('size', 22), color=color, alpha=layer.get('alpha', 0.85), edgecolor='none', label=label, zorder=3)
    elif layer['kind'] == 'bars':
        i, n = slot
        w = 0.8 / n
        ax.bar(np.asarray(x) + (i - (n - 1) / 2) * w, y, width=w, color=color, edgecolor='black', linewidth=0.8, label=label)
    for j, (a, b) in enumerate(zip(np.asarray(x).tolist(), np.asarray(y).tolist())):
        rows.append([place, layer.get('label') or layer['y'], a, b,
                     '' if lo is None else np.asarray(lo)[j], '' if hi is None else np.asarray(hi)[j]])


def timeline(ax, layer, panel, entries, inputs, names, rows):
    """One row per place: dates of the layer's events, coloured by category, filled when `filled_if` is set."""
    cats, handles = {}, []
    for i, e in enumerate(entries):
        df, _ = table_for(e['value'], {**layer, 'x': layer['x']})
        if df is None:
            continue
        place = place_of(e, names)
        t = pd.to_datetime(df[pick(df, layer['x'])], errors='coerce')
        cc = pick(df, layer.get('color_by'))
        fc = pick(df, layer.get('filled_if'))
        for j in range(len(df)):
            cat = str(df[cc].iloc[j]) if cc else 'event'
            col = cats.setdefault(cat, DEFAULT_COLORS[len(cats) % len(DEFAULT_COLORS)])
            filled = bool(fc) and str(df[fc].iloc[j]).strip().lower() not in NONE
            ax.scatter(t.iloc[j], i, s=60, facecolor=col if filled else 'white', edgecolor=col, linewidth=1.6, zorder=3)
            rows.append([place, cat, t.iloc[j].date().isoformat() if pd.notna(t.iloc[j]) else '', i, 'yes' if filled else 'no', ''])
    ax.set_yticks(range(len(entries)))
    ax.set_yticklabels([place_of(e, names) for e in entries])
    ax.set_ylim(len(entries) - 0.5, -0.5)
    ax.xaxis.set_major_locator(mdates.YearLocator(base=5))
    ax.xaxis.set_major_formatter(mdates.DateFormatter('%Y'))
    for cat, col in cats.items():
        handles.append(Line2D([], [], ls='', marker='o', markersize=8, color=col, label=cat.replace('_', ' ')))
    if layer.get('filled_if'):
        handles.append(Line2D([], [], ls='', marker='o', markersize=8, markerfacecolor='white', markeredgecolor=PALETTE['neutral_dark'],
                              label=layer.get('unfilled_label', 'not attributed')))
    return handles


def main():
    P = payload()
    spec = P.get('figure') or {}
    if isinstance(spec, str):
        spec = json.loads(spec)
    if not spec.get('panels'):
        fail('figure needs panels')
    out_dir = Path(P.get('output_dir') or os.environ.get('SKILL_PARAM_OUTPUT_DIR') or 'Analysis/study/compare')
    out_dir.mkdir(parents=True, exist_ok=True)
    names = place_names()
    inputs = {k: (json.loads(v) if isinstance(v, str) else v) for k, v in P.items() if isinstance(v, (list, str)) and k not in ('output_dir', 'display_units')}
    first = next(l for p in spec['panels'] for l in p['layers'])
    entries = [e for e in inputs.get(first['input']) or [] if isinstance(e, dict)]
    if not entries:
        fail(f"no files for '{first['input']}'")
    apply_publication_style(font_size=14, axes_linewidth=2)
    per_place = spec.get('layout') == 'per_place'
    n = len(entries) if per_place else len(spec['panels'])
    ncol = min(n, spec.get('columns', 3))
    nrow = ceil(n / ncol)
    w, h = spec.get('panel_size', [4.6, 3.8])
    fig, axes = plt.subplots(nrow, ncol, figsize=(w * ncol, h * nrow + 0.6), squeeze=False,
                             sharex=per_place, sharey=per_place)
    axes = axes.ravel()
    for ax in axes[n:]:
        ax.set_visible(False)
    rows, handles = [], None
    place_colors = {place_of(e, names): DEFAULT_COLORS[i % len(DEFAULT_COLORS)] for i, e in enumerate(entries)}

    for k in range(n):
        ax = axes[k]
        panel = spec['panels'][0 if per_place else k]
        bars = [l for l in panel['layers'] if l['kind'] == 'bars']
        if any(l['kind'] == 'timeline' for l in panel['layers']):
            handles = timeline(ax, panel['layers'][0], panel, [e for e in inputs.get(panel['layers'][0]['input']) or []], inputs, names, rows)
        else:
            for li, layer in enumerate(panel['layers']):
                group = [e for e in inputs.get(layer['input']) or [] if isinstance(e, dict)]
                todo = [group[k]] if per_place and k < len(group) else ([] if per_place else group)
                for e in todo:
                    df, _ = table_for(e['value'], layer)
                    if df is None:
                        emit_missing(layer, e)
                        continue
                    place = place_of(e, names)
                    color = PALETTE.get(layer.get('color'), DEFAULT_COLORS[li % len(DEFAULT_COLORS)]) if per_place else place_colors[place]
                    label = layer.get('label') if per_place else (place if li == 0 or layer['kind'] in ('bars',) else None)
                    slot = (bars.index(layer), len(bars)) if per_place and layer in bars else (list(place_colors).index(place), len(place_colors))
                    draw(ax, layer, panel, df, color, label, rows, place, slot)
        if per_place:
            ax.set_title(place_of(entries[k], names), fontsize=14)
        elif panel.get('title'):
            ax.set_title(panel['title'], fontsize=14)
        if panel['x'].get('scale') == 'log':
            ax.set_xscale('log')
        if panel['y'].get('scale') == 'log':
            ax.set_yscale('log')
        if panel['x'].get('kind') == 'month':
            ax.set_xticks(range(1, 13))
            ax.set_xticklabels(list(MONTHS))
        if panel['x'].get('kind') != 'date' or not any(l['kind'] == 'timeline' for l in panel['layers']):
            ax.set_xlabel(axis_label(panel['x']))
        if not any(l['kind'] == 'timeline' for l in panel['layers']):
            ax.set_ylabel(axis_label(panel['y']))
        if panel['y'].get('zero_line'):
            ax.axhline(0, color=PALETTE['neutral'], lw=1)
    if per_place:
        for ax in axes[:n]:
            ax.label_outer()
    if handles:
        axes[0].legend(handles=handles, loc='upper left', bbox_to_anchor=(1.01, 1), borderaxespad=0)
    else:
        h, lab = axes[0].get_legend_handles_labels()
        if h:
            axes[0].legend(h, lab, loc=spec.get('legend', 'best'), fontsize=11)

    name = re.sub(r'[^A-Za-z0-9_-]+', '_', spec.get('name') or 'comparison')
    fig_path = out_dir / f'{name}.png'
    finalize_figure(fig, fig_path, pad=0.8, bbox_inches='tight')
    table = out_dir / f'{name}.csv'
    cols = ['place', 'series', 'x', 'y', 'lower', 'upper']
    with open(table, 'w', newline='', encoding='utf-8') as f:
        wr = csv.writer(f)
        wr.writerow(cols)
        wr.writerows(rows)
    complete({
        'output_file': str(fig_path).replace('\\', '/'), 'outputs': [str(fig_path).replace('\\', '/'), str(table).replace('\\', '/')],
        'places': list(place_colors), 'n_values': len(rows),
    })


def emit_missing(layer, e):
    hydroclaw.emit(type='progress', message=f"{e.get('question')}: no CSV in {e.get('value')} has the columns of layer '{layer.get('label') or layer.get('y')}'")


if __name__ == '__main__':
    try:
        main()
    except hydroclaw._Done:
        pass
