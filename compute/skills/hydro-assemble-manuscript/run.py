#!/usr/bin/env python3
"""
hydro-assemble-manuscript/run.py
Builds a submission-structured manuscript from what the project recorded,
so every method statement, number, figure and citation traces to a run:

  workflow_brief.json scope      -> Study Area and Data
  .hydroclaw/plan.json + runs    -> Methods (each skill's methodsText with the
                                    run's actual params/results; package
                                    methods cite the package and version)
  run results / output tables    -> Results (tables, key numbers, figures)
  .hydroclaw/decisions.jsonl     -> Methods notes
  run records (versions, commit) -> Data / Software availability
  compute/references.bib         -> references.bib (cited subset)

Introduction, Discussion and Abstract are slots for the agent/author,
delimited by <!-- SLOT:name --> ... <!-- /SLOT:name -->; their content is
kept when the manuscript is re-assembled after new runs.

Outputs in Reporting/paper/: manuscript.qmd, references.bib, _quarto.yml,
and, when Quarto is not installed, manuscript.docx (python-docx) and
manuscript.tex (natbib) rendered directly.

Params: title, authors (JSON list), journal (generic|agu|copernicus), output_dir, render (true)
"""
import csv
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
COMPUTE = HERE.parent.parent
SKILLS = COMPUTE / 'skills'


def emit(**f):
    print(json.dumps(f, default=str), flush=True)


def fail(msg):
    emit(type='error', message=msg)
    sys.exit(1)


def load_json(p, default=None):
    try:
        return json.loads(Path(p).read_text(encoding='utf-8'))
    except Exception:
        return default


# ── Bibliography ───────────────────────────────────────────────────────────────
def parse_bib(text):
    entries = {}
    for m in re.finditer(r'@(\w+)\s*\{\s*([^,\s]+)\s*,(.*?)\n\}', text, re.S):
        kind, key, body = m.group(1), m.group(2), m.group(3)
        fields = {k.lower(): v.strip() for k, v in re.findall(r'(\w+)\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}', body)}
        entries[key] = {'kind': kind, 'raw': m.group(0), **fields}
    return entries


def author_year(e):
    authors = [a.strip() for a in re.split(r'\s+and\s+', e.get('author', ''))]
    def surname(a):
        a = a.strip('{}')
        return a.split(',')[0].strip() if ',' in a else a.split()[-1] if a else '?'
    names = [surname(a) for a in authors if a and a.lower() != 'others']
    if not names:
        who = '?'
    elif len(names) == 1:
        who = names[0]
    elif len(names) == 2 and 'others' not in e.get('author', ''):
        who = f"{names[0]} and {names[1]}"
    else:
        who = f"{names[0]} et al."
    return re.sub(r'[{}\\\']', '', who), e.get('year', 'n.d.')


# ── Templating ─────────────────────────────────────────────────────────────────
def lookup(obj, dotted):
    for k in dotted.split('.'):
        if isinstance(obj, dict):
            obj = obj.get(k)
        elif isinstance(obj, list) and k.isdigit() and int(k) < len(obj):
            obj = obj[int(k)]
        else:
            return None
    return obj


def fmt(v):
    if isinstance(v, bool):
        return 'yes' if v else 'no'
    if isinstance(v, float):
        return f"{v:,.4g}" if abs(v) < 1000 else f"{v:,.0f}"
    if isinstance(v, int):
        return f"{v:,}" if abs(v) >= 10000 else str(v)
    if isinstance(v, list):
        items = [fmt(x) for x in v]
        return ', '.join(items[:-1]) + (' and ' if len(items) > 1 else '') + items[-1] if items else ''
    if isinstance(v, dict):
        return ', '.join(f"{k} {fmt(x)}" for k, x in v.items())
    return '' if v is None else str(v)


def fill(template, params, result):
    def sub(m):
        root, path = m.group(1), m.group(2)
        v = lookup(params if root == 'params' else result, path)
        return fmt(v) if v is not None else f"[{root}.{path}?]"
    text = re.sub(r'\{(params|result)\.([A-Za-z0-9_.]+)\}', sub, template)
    return text.replace('confidence_level', 'confidence')


# ── Project records ────────────────────────────────────────────────────────────
def latest_runs(project):
    """Most recent successful run per (plan step or skill), from pipelines first, then single runs."""
    runs_dir = project / '.hydroclaw' / 'runs'
    records = {}
    for f in sorted(runs_dir.glob('*.json')):
        r = load_json(f, {})
        r['_record'] = f".hydroclaw/runs/{f.name}"
        records[f.name] = r
    steps = []
    pipes = sorted((project / '.hydroclaw' / 'pipelines').glob('*.json'), key=lambda p: p.stat().st_mtime)
    if pipes:
        latest = load_json(pipes[-1], {})
        for t in latest.get('tasks', []):
            if t.get('status') != 'complete':
                continue
            rec = records.get(Path(t.get('provenanceFile') or '').name)
            steps.append({'step': t['id'], 'purpose': t.get('purpose'), 'capability': t.get('capability'),
                          'skill': t['skill'], 'record': rec or {'params': t.get('params'), 'result': t.get('output'), 'skill': t['skill']}})
    seen = {s['record'].get('_record') for s in steps}
    # Single runs not part of that pipeline (e.g. run_method calls), newest per skill/method.
    singles = {}
    for name, r in records.items():
        res = r.get('result') or {}
        if r.get('_record') in seen or r.get('exitCode') != 0 or res.get('type') == 'error' or r.get('via') == 'hydro-swarm':
            continue
        singles[res.get('method_id') or r.get('skill')] = r
    for key, r in singles.items():
        steps.append({'step': key, 'purpose': None, 'capability': (r.get('capabilities') or [None])[0], 'skill': r.get('skill'), 'record': r})
    return steps


def manifest(skill_id):
    for root in (SKILLS, Path.home() / '.hydroclaw' / 'skills', Path.cwd() / '.hydroclaw' / 'skills'):
        m = load_json(root / skill_id / 'skill.json', None)
        if m:
            return m
    return {}


def capability_labels():
    caps = (load_json(COMPUTE / 'capabilities.json', {}) or {}).get('capabilities', {})
    return {k: v.get('label', k) for k, v in caps.items()}


def catalog():
    return {m['id']: m for m in (load_json(COMPUTE / 'methods' / 'catalog.json', {}) or {}).get('methods', [])}


# ── Results extraction ─────────────────────────────────────────────────────────
def read_csv(path, project):
    p = Path(path)
    p = p if p.is_absolute() else project / p
    try:
        with open(p, newline='') as f:
            return list(csv.DictReader(f))
    except OSError:
        return None


def typed_block(r):
    """Generic rendering of a skill's typed results: metrics and small tables."""
    para, table = '', None
    metrics = r.get('metrics') or {}
    if metrics:
        items = []
        for k, m in list(metrics.items())[:12]:
            v = m.get('value') if isinstance(m, dict) else m
            u = m.get('units') if isinstance(m, dict) else None
            items.append(f"{k.replace('_', ' ')} = {fmt(v)}{f' {u}' if u else ''}")
        para = 'Key results: ' + '; '.join(items) + '.'
    for t in (r.get('tables') or [])[:1]:
        rows, cols = t.get('rows'), t.get('columns')
        if rows and cols and len(rows) <= 40:
            table = '\n'.join(['| ' + ' | '.join(str(c) for c in cols) + ' |', '|' + '---|' * len(cols)]
                              + ['| ' + ' | '.join(fmt(c) if isinstance(c, (int, float)) else str(c) for c in row) + ' |' for row in rows])
    return para, table


def result_block(step, project):
    """(markdown paragraph, optional table markdown) for one step's results."""
    cap = step['capability'] or ''
    r = (step['record'].get('result') or {})
    if r.get('metrics') or r.get('tables'):
        return typed_block(r)
    if cap == 'frequency.flood.annual':
        rows = read_csv(r.get('output_file', ''), project) or []
        q100 = next((x for x in rows if x.get('return_period_yr') in ('100', '100.0')), None)
        text = (f"The fitted distribution ({r.get('method', '')}) gives a 100-year flood of {fmt(float(q100['flow_cfs']))} cfs "
                f"({fmt(r.get('confidence_level', 0.9) * 100 if isinstance(r.get('confidence_level'), (int, float)) else 90)}% limits "
                f"{fmt(float(q100['ci_low_cfs']))}–{fmt(float(q100['ci_high_cfs']))} cfs) from {r.get('n_years')} water years."
                if q100 else '')
        table = None
        if rows:
            table = ['| Return period (yr) | Discharge (cfs) | Lower limit (cfs) | Upper limit (cfs) |', '|---:|---:|---:|---:|']
            table += [f"| {x['return_period_yr']} | {fmt(float(x['flow_cfs']))} | {fmt(float(x['ci_low_cfs']))} | {fmt(float(x['ci_high_cfs']))} |" for x in rows]
            table = '\n'.join(table)
        return text, table
    if cap == 'trend.monotonic':
        mk, mmk, sen, pt = r.get('modified_mann_kendall', {}), r.get('mann_kendall', {}), r.get('sens_slope', {}), r.get('pettitt_change_point', {})
        if not mk:
            return '', None
        return (f"For {r.get('variable')} ({r.get('n_records')} {r.get('timestep')} values, {fmt(r.get('period'))}), the Mann-Kendall test "
                f"gives Z = {fmt(mmk.get('Z'))} (p = {fmt(mmk.get('p_value'))}); with the Hamed-Rao correction, p = {fmt(mk.get('p_value'))} "
                f"({mk.get('trend', '').replace('_', ' ')}). The Sen slope is {fmt(sen.get('slope_per_decade'))} {sen.get('units', '')}. "
                f"The Pettitt test {'identifies' if pt.get('significant') else 'does not identify'} a change point "
                f"(most likely {pt.get('date')}, p = {fmt(pt.get('p_value'))})."), None
    if cap.startswith('drought.index'):
        s = r.get('summary') or r.get('latest') or {}
        parts = []
        for k, v in s.items():
            if isinstance(v, dict):
                if 'min' in v:
                    parts.append(f"{k} ranges from {fmt(v.get('min'))} to {fmt(v.get('max'))} (latest {fmt(v.get('latest'))})")
                elif 'value' in v:
                    parts.append(f"the latest {k} is {fmt(v.get('value'))} ({v.get('class')})")
        return (f"Over {r.get('record_years')} years, " + '; '.join(parts) + '.') if parts else '', None
    if cap == 'baseflow.separation':
        return f"The baseflow index over {r.get('record_years')} years is {fmt(r.get('bfi'))}.", None
    if cap == 'balance.catchment':
        m = r.get('mean_annual', {})
        return (f"Over {r.get('complete_water_years')} complete water years ({fmt(r.get('water_years'))}), mean annual precipitation is "
                f"{fmt(m.get('P_mm'))} mm and streamflow {fmt(m.get('Q_mm'))} mm (runoff ratio {fmt(m.get('runoff_ratio'))}); "
                f"the residual ({r.get('residual_meaning')}) averages {fmt(m.get('residual_mm'))} mm/yr."), None
    if cap.startswith('fetch.') or cap.startswith('figure.') or cap.startswith('transform.') or cap.startswith('qaqc.'):
        return '', None
    skip = {'type', 'script', 'script_sha256', 'packages', 'method_id', 'output_file', 'outputs', 'claim_result', 'r_version', 'method'}
    scalars = {k: v for k, v in r.items() if k not in skip and isinstance(v, (int, float, str)) and len(str(v)) < 80}
    return ('Key results: ' + '; '.join(f"{k.replace('_', ' ')} = {fmt(v)}" for k, v in list(scalars.items())[:10]) + '.') if scalars else '', None


# ── Manuscript text ────────────────────────────────────────────────────────────
def slot(name, existing, placeholder):
    body = existing.get(name, f"*[{placeholder}]*")
    return f"<!-- SLOT:{name} -->\n{body}\n<!-- /SLOT:{name} -->"


def existing_slots(path):
    try:
        text = path.read_text(encoding='utf-8')
    except OSError:
        return {}
    return {m.group(1): m.group(2).strip() for m in re.finditer(r'<!-- SLOT:(\w+) -->\n(.*?)\n<!-- /SLOT:\1 -->', text, re.S)}


def build(project, out_dir, title, authors, journal):
    brief = load_json(project / 'workflow_brief.json', {}) or {}
    scope = brief.get('scope') or {}
    area = scope.get('studyArea') or {}
    period = scope.get('period') or {}
    steps = latest_runs(project)
    if not steps:
        fail("No successful runs recorded in .hydroclaw/ yet; run the analysis before assembling the manuscript")
    cat = catalog()
    labels = capability_labels()
    cited = set()
    methods, data_par, results, figures, software = [], [], [], [], {}
    for s in steps:
        rec = s['record']
        params, res = rec.get('params') or {}, rec.get('result') or {}
        if rec.get('runtime'):
            software[rec['runtime']] = rec.get('runtimeVersion') or rec['runtime']
        mid = res.get('method_id')
        if mid and mid in cat:
            m = cat[mid]
            pk = res.get('packages') or {}
            versions = ', '.join(f"{p} {v}" for p, v in pk.items() if v) or ', '.join(m.get('packages', []))
            cite = f" [@{m['citation']}]" if m.get('citation') and not m['citation'].startswith('http') else ''
            if cite:
                cited.add(m['citation'])
            text = f"{s['purpose'] or m['summary']} was computed with `{m['function']}` ({versions}){cite}; the script is archived as `{res.get('script')}`."
            for p, v in pk.items():
                if v:
                    software[p] = v
        else:
            man = manifest(s['skill'])
            tpl = man.get('methodsText') or ''
            text = fill(tpl, params, res) if tpl else ''
            cited.update(man.get('references', []))
        cited.update(re.findall(r'@([A-Za-z0-9_]+)', text))
        cap = s['capability'] or ''
        if text:
            (data_par if cap.startswith('fetch.') else methods).append(text)
        if cap.startswith('figure.') and res.get('output_file'):
            figures.append((res['output_file'], s['purpose'] or labels.get(cap, 'Figure')))
        else:
            para, table = result_block(s, project)
            if para or table:
                head = s['purpose'] or labels.get(cap) or res.get('method_id') or str(s['step'])
                parts = str(s['step']).split('__')[1:]
                if parts:
                    head = f"{head} ({', '.join(parts)})"
                results.append((head, para, table))

    decisions = [json.loads(l) for l in (project / '.hydroclaw' / 'decisions.jsonl').read_text(encoding='utf-8').splitlines() if l.strip()] \
        if (project / '.hydroclaw' / 'decisions.jsonl').exists() else []
    commit = next((s['record'].get('hydroclawCommit') for s in steps if s['record'].get('hydroclawCommit')), None)

    qmd_path = out_dir / 'manuscript.qmd'
    slots = existing_slots(qmd_path)
    rel = os.path.relpath(project, out_dir).replace('\\', '/')
    L = ['---', f'title: "{title}"', 'author:'] + [f'  - name: "{a}"' for a in (authors or ['Author Name'])]
    L += [f'date: "{date.today().isoformat()}"', 'bibliography: references.bib', 'format:', '  docx: default', '  pdf:', '    documentclass: article',
          '    cite-method: natbib', '---', '', '## Abstract {.unnumbered}', '', slot('abstract', slots, 'Abstract: 150-250 words, written last'), '',
          '## Introduction', '', slot('introduction', slots, 'Introduction: motivation, prior work with citations, gap, objective'), '',
          '## Study Area and Data', '']
    where = area.get('name') or (f"USGS gage {area['site']}" if area.get('site') else 'the study location')
    loc = []
    if area.get('site'):
        loc.append(f"USGS gage {area['site']}")
    if area.get('lat') is not None:
        loc.append(f"{abs(area['lat']):.4f}°{'N' if area['lat'] >= 0 else 'S'}, {abs(area['lon']):.4f}°{'E' if area['lon'] >= 0 else 'W'}")
    if area.get('areaKm2'):
        loc.append(f"drainage area {fmt(area['areaKm2'])} km²")
    L.append(f"The study focuses on {where}" + (f" ({'; '.join(loc)})" if loc else '')
             + (f" over {period.get('start')} to {period.get('end')}" if period.get('start') else '') + '.')
    L += [''] + data_par + ['', '## Methods', ''] + methods
    if decisions:
        L += ['', 'Analysis decisions:', ''] + [f"- {d['what']}" + (f" ({d['why']})" if d.get('why') else '') for d in decisions]
    L += ['', '## Results', '']
    for head, para, table in results:
        L += [f"### {head[:1].upper() + head[1:]}", '']
        if para:
            L += [para, '']
        if table:
            L += [table, '', f": {head}", '']
    for i, (fig, cap) in enumerate(figures, 1):
        L += [f"![{cap}]({rel}/{fig.replace(chr(92), '/')}){{#fig-{i}}}", '']
    repro = reproduction_rows(project)
    L += ['## Discussion', '', slot('discussion', slots, 'Discussion: interpret results against prior studies, limitations, implications'), '',
          '## Conclusions', '', slot('conclusions', slots, 'Conclusions'), '',
          '## Data Availability', '']
    sources = [t for t in data_par]
    L.append('Input data were retrieved from public services as described in Section 2; the retrieval parameters and file checksums of every run are recorded in the project\'s `.hydroclaw/runs/` provenance records.'
             if sources else 'All inputs and their checksums are recorded in the project\'s `.hydroclaw/runs/` provenance records.')
    L += ['', '## Software and Code Availability', '']
    L.append('Analyses were run with HydroClaw' + (f" (commit {commit[:10]})" if commit else '') + ' using '
             + ', '.join(f"{k} {v}" if k not in ('python', 'r', 'node') else str(v) for k, v in software.items()) + '. '
             + 'Each result links to the exact script or skill version in its run record.')
    if repro:
        L += ['', '## Appendix: Reproduction of Published Values', '',
              'Values reported in the source publication compared with values reproduced by the validated skills (validation records in `.hydroclaw/validations/`).', '',
              '| Quantity | Published | Reproduced | Tolerance | Match |', '|---|---:|---:|---:|---|']
        L += [f"| {r['label']} | {fmt(r['expected'])} | {fmt(r['got'])} | {fmt(r['tolerance'])} | {'yes' if r['pass'] else 'no'} |" for r in repro]
        L += ['', ': Reproduction of published values', '']
    L += ['', '## References', '', '::: {#refs}', ':::', '']
    qmd = '\n'.join(L)
    return qmd, cited, figures, results


def reproduction_rows(project):
    """Latest validation checks per skill that compared against reference values."""
    vdir = project / '.hydroclaw' / 'validations'
    latest = {}
    for f in sorted(vdir.glob('*.json')) if vdir.is_dir() else []:
        rec = load_json(f, {}) or {}
        if rec.get('skill'):
            latest[rec['skill']] = rec
    rows = []
    for rec in latest.values():
        rows += [c for c in rec.get('checks', []) if c.get('expected') is not None]
    return rows


def write_bib(cited, out_dir, slot_text=''):
    master = parse_bib((COMPUTE / 'references.bib').read_text(encoding='utf-8'))
    # Entries the author/agent added for the narrative are kept across re-assembly.
    existing = parse_bib((out_dir / 'references.bib').read_text(encoding='utf-8')) if (out_dir / 'references.bib').exists() else {}
    added = {k: v for k, v in existing.items() if k not in master}
    cited = set(cited) | set(re.findall(r'@([A-Za-z0-9_]+)', slot_text))
    used = {k: master[k] for k in sorted(cited) if k in master}
    used.update({k: v for k, v in added.items()})
    missing = sorted(k for k in cited if k not in master and k not in added)
    (out_dir / 'references.bib').write_text('\n\n'.join(e['raw'] for e in used.values()) + '\n', encoding='utf-8')
    return used, missing


# ── Direct renderers (used when Quarto isn't installed) ────────────────────────
def md_blocks(qmd):
    body = qmd.split('---', 2)[2] if qmd.startswith('---') else qmd
    body = re.sub(r'<!-- /?SLOT:\w+ -->\n?', '', body)
    return [b for b in re.split(r'\n\s*\n', body) if b.strip()]


def cite_text(text, bib):
    def one(k):
        return ', '.join(author_year(bib[k])) if k in bib else k
    text = re.sub(r'\[((?:@[A-Za-z0-9_]+;?\s*)+)\]', lambda m: '(' + '; '.join(one(k) for k in re.findall(r'@([A-Za-z0-9_]+)', m.group(1))) + ')', text)
    return re.sub(r'@([A-Za-z0-9_]+)', lambda m: (lambda a: f"{a[0]} ({a[1]})")(author_year(bib[m.group(1)])) if m.group(1) in bib else m.group(0), text)


def render_docx(qmd, bib, title, authors, out_dir, project):
    from docx import Document
    from docx.shared import Inches
    doc = Document()
    doc.add_heading(title, 0)
    doc.add_paragraph(', '.join(authors or []))
    for b in md_blocks(qmd):
        b = b.strip()
        if b.startswith('::: {#refs}') or b == ':::':
            continue
        if b.startswith('#'):
            level = len(b) - len(b.lstrip('#'))
            doc.add_heading(re.sub(r'\s*\{[^}]*\}$', '', b.lstrip('#').strip()), min(level, 3))
            if 'References' in b:
                for k, e in sorted(bib.items(), key=lambda kv: author_year(kv[1])):
                    who, yr = author_year(e)
                    doc.add_paragraph(f"{re.sub(r'[{}]', '', e.get('author', who))} ({yr}). {re.sub(r'[{}]', '', e.get('title', ''))}. "
                                      f"{re.sub(r'[{}]', '', e.get('journal', e.get('booktitle', e.get('institution', ''))))}"
                                      + (f". https://doi.org/{e['doi']}" if e.get('doi') else ''))
            continue
        m = re.match(r'!\[(.*?)\]\((.*?)\)', b)
        if m:
            img = (out_dir / m.group(2)).resolve()
            if img.exists():
                doc.add_picture(str(img), width=Inches(6))
            doc.add_paragraph(m.group(1)).italic = True
            continue
        if b.startswith('|'):
            lines = [l for l in b.splitlines() if l.startswith('|') and not re.match(r'^\|[\s:|-]+\|$', l)]
            cells = [[c.strip() for c in l.strip('|').split('|')] for l in lines]
            t = doc.add_table(rows=len(cells), cols=len(cells[0]))
            t.style = 'Light Grid Accent 1'
            for i, row in enumerate(cells):
                for j, c in enumerate(row):
                    t.cell(i, j).text = c
            cap = [l for l in b.splitlines() if l.startswith(': ')]
            if cap:
                doc.add_paragraph(cap[0][2:])
            continue
        if b.startswith(': '):
            doc.add_paragraph(b[2:])
            continue
        if b.startswith('- '):
            for item in b.splitlines():
                doc.add_paragraph(cite_text(item[2:], bib), style='List Bullet')
            continue
        doc.add_paragraph(cite_text(re.sub(r'[*`]', '', b), bib))
    path = out_dir / 'manuscript.docx'
    doc.save(path)
    return path


def tex_escape(s):
    s = re.sub(r'([&%$#_])', r'\\\1', s)
    return s.replace('°', r'$^\circ$').replace('²', r'$^2$').replace('–', '--').replace('≥', r'$\geq$')


def render_tex(qmd, title, authors, out_dir):
    L = [r'\documentclass[11pt]{article}', r'\usepackage[margin=1in]{geometry}', r'\usepackage{graphicx}', r'\usepackage{booktabs}',
         r'\usepackage[round]{natbib}', r'\usepackage[hidelinks]{hyperref}', f"\\title{{{tex_escape(title)}}}",
         f"\\author{{{' \\and '.join(tex_escape(a) for a in (authors or ['Author Name']))}}}", r'\begin{document}', r'\maketitle']
    for b in md_blocks(qmd):
        b = b.strip()
        if b.startswith('::: {#refs}') or b == ':::':
            continue
        if b.startswith('#'):
            level = len(b) - len(b.lstrip('#'))
            h = re.sub(r'\s*\{[^}]*\}$', '', b.lstrip('#').strip())
            if h == 'References':
                continue
            star = '*' if 'unnumbered' in b or h == 'Abstract' else ''
            L.append(f"\\{'sub' * (level - 2)}section{star}{{{tex_escape(h)}}}")
            continue
        m = re.match(r'!\[(.*?)\]\((.*?)\)', b)
        if m:
            L += [r'\begin{figure}[ht]\centering', f"\\includegraphics[width=\\linewidth]{{{m.group(2)}}}",
                  f"\\caption{{{tex_escape(m.group(1))}}}", r'\end{figure}']
            continue
        if b.startswith('|'):
            lines = [l for l in b.splitlines() if l.startswith('|') and not re.match(r'^\|[\s:|-]+\|$', l)]
            cells = [[tex_escape(c.strip()) for c in l.strip('|').split('|')] for l in lines]
            cap = next((l[2:] for l in b.splitlines() if l.startswith(': ')), '')
            L += [r'\begin{table}[ht]\centering', f"\\caption{{{tex_escape(cap)}}}", f"\\begin{{tabular}}{{{'r' * len(cells[0])}}}", r'\toprule',
                  ' & '.join(cells[0]) + r' \\', r'\midrule'] + [' & '.join(r) + r' \\' for r in cells[1:]] + [r'\bottomrule', r'\end{tabular}', r'\end{table}']
            continue
        if b.startswith(': '):
            continue
        text = re.sub(r'`([^`]*)`', r'\\texttt{\1}', tex_escape(b.replace('*', '')))
        text = re.sub(r'\[((?:@[A-Za-z0-9\\_]+;?\s*)+)\]', lambda mm: '\\citep{' + ','.join(k.replace('\\_', '_') for k in re.findall(r'@([A-Za-z0-9\\_]+)', mm.group(1))) + '}', text)
        text = re.sub(r'@([A-Za-z0-9\\_]+)', lambda mm: '\\citet{' + mm.group(1).replace('\\_', '_') + '}', text)
        if text.startswith('- '):
            text = '\\begin{itemize}\n' + '\n'.join('\\item ' + l[2:] for l in text.splitlines()) + '\n\\end{itemize}'
        L.append(text)
    L += [r'\bibliographystyle{plainnat}', r'\bibliography{references}', r'\end{document}']
    path = out_dir / 'manuscript.tex'
    path.write_text('\n\n'.join(L) + '\n', encoding='utf-8')
    return path


def main():
    emit(type='start', message='Assembling manuscript from run records')
    project = Path.cwd()
    out_dir = project / os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Reporting/paper')
    out_dir.mkdir(parents=True, exist_ok=True)
    brief = load_json(project / 'workflow_brief.json', {}) or {}
    title = os.environ.get('SKILL_PARAM_TITLE') or brief.get('title') or 'Untitled study'
    try:
        authors = json.loads(os.environ.get('SKILL_PARAM_AUTHORS', '[]') or '[]')
    except json.JSONDecodeError:
        authors = [a.strip() for a in os.environ.get('SKILL_PARAM_AUTHORS', '').split(',') if a.strip()]
    journal = os.environ.get('SKILL_PARAM_JOURNAL', 'generic')
    render = os.environ.get('SKILL_PARAM_RENDER', 'true').lower() not in ('0', 'false', 'no')

    qmd, cited, figures, results = build(project, out_dir, title, authors, journal)
    slot_text = '\n'.join(v for v in existing_slots(out_dir / 'manuscript.qmd').values() if not v.startswith('*['))
    used, missing = write_bib(cited, out_dir, slot_text)
    (out_dir / 'manuscript.qmd').write_text(qmd, encoding='utf-8')
    fmt_note = {'agu': '# AGU: quarto add quarto-journals/agu, then use format: agu-pdf',
                'copernicus': '# Copernicus (HESS/NHESS): quarto add quarto-journals/copernicus, then use format: copernicus-pdf'}.get(journal, '')
    (out_dir / '_quarto.yml').write_text(f"project:\n  type: default\n{fmt_note}\n", encoding='utf-8')
    emit(type='progress', message=f"manuscript.qmd: {len(results)} result sections, {len(figures)} figures, {len(used)} references")

    rendered, notes = [], []
    if render:
        quarto = shutil.which('quarto')
        if quarto:
            for f in ('docx', 'pdf'):
                p = subprocess.run([quarto, 'render', 'manuscript.qmd', '--to', f], cwd=out_dir, capture_output=True, text=True)
                (rendered if p.returncode == 0 else notes).append(f"manuscript.{f}" if p.returncode == 0 else f"quarto {f}: {p.stderr.strip()[-300:]}")
        else:
            notes.append('Quarto not installed: rendered .docx and .tex directly')
            try:
                rendered.append(str(render_docx(qmd, used, title, authors, out_dir, project).relative_to(project)))
            except ImportError:
                notes.append('python-docx missing; .docx not written')
            rendered.append(str(render_tex(qmd, title, authors, out_dir).relative_to(project)))

    slots = existing_slots(out_dir / 'manuscript.qmd')
    todo = [k for k, v in slots.items() if v.startswith('*[')]
    emit(type='complete', output_file=str((out_dir / 'manuscript.qmd').relative_to(project)),
         outputs=[str((out_dir / f).relative_to(project)) for f in ('manuscript.qmd', 'references.bib')] + rendered,
         result_sections=[h for h, _, _ in results], figures=[f for f, _ in figures], references=sorted(used),
         unresolved_citations=missing, slots_to_write=todo, notes=notes,
         claim_result={'all_citations_resolved': not missing, 'has_results': bool(results), 'narrative_complete': not todo})


if __name__ == '__main__':
    main()
