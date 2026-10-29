#!/usr/bin/env python3
"""
hydro-assemble-manuscript/run.py
Gathers what a study recorded into a facts sheet and lays out the
manuscript around it, so every method, number, figure and citation in the
paper traces to a run:

  workflow_brief.json scope, study map    -> places, period, units
  Data/<dataset>/dataset.json             -> datasets (request, version, records)
  question plans + runs                   -> methods (procedure, implementation,
                                             package versions, references) and
                                             results (numbers, tables, figures)
  .hydroclaw/decisions.jsonl              -> analysis decisions

Outputs in Reporting/paper/:
  facts.md / facts.json   the facts sheet (facts.json feeds the number check)
  manuscript.qmd          sections as slots (<!-- SLOT:name -->), kept across
                          re-assembly: data, methods and results are drafted
                          by the agent from facts.md; abstract, introduction,
                          discussion and conclusions are the author's. Data and
                          software availability come from the records.
  references.bib          every reference the facts or the text cite
  .docx / .tex            rendered with Quarto if installed, else directly

Params: title, authors (JSON list), journal (generic|agu|copernicus), output_dir, render (true)
"""
import csv
import json
import math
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
    au = e.get('author', '')
    # A braced author is one organization, whose name may contain "and".
    authors = [au.strip('{}')] if au.startswith('{') and au.endswith('}') else [a.strip() for a in re.split(r'\s+and\s+', au)]
    def surname(a):
        a = a.strip('{}')
        if len(authors) == 1 and au.startswith('{'):
            return a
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
def study_questions(project):
    """The study's questions (.hydroclaw/questions.json); one unnamed question for older studies."""
    data = load_json(project / '.hydroclaw' / 'questions.json', None) or {}
    return data.get('questions') or [{'id': 'q1', 'text': None, 'places': None}]


def latest_runs(project, questions):
    """Per question, the steps its latest finished pipeline completed; then single runs (e.g. run_method calls)."""
    runs_dir = project / '.hydroclaw' / 'runs'
    records = {}
    for f in sorted(runs_dir.glob('*.json')):
        r = load_json(f, {})
        r['_record'] = f".hydroclaw/runs/{f.name}"
        records[f.name] = r
    steps = []
    pipes = sorted((load_json(p, {}) or {} for p in (project / '.hydroclaw' / 'pipelines').glob('*.json')),
                   key=lambda p: str(p.get('startedAt')))
    for q in questions:
        # Pipelines from before questions belong to q1.
        own = [p for p in pipes if (p.get('questionId') or 'q1') == q['id']]
        if not own:
            continue
        done = [p for p in own if p.get('status') == 'complete']
        for t in (done or own)[-1].get('tasks', []):
            if t.get('status') != 'complete':
                continue
            rec = records.get(Path(t.get('provenanceFile') or '').name)
            steps.append({'question': q['id'], 'step': t['id'], 'purpose': t.get('purpose'), 'capability': t.get('capability'),
                          'skill': t['skill'], 'record': rec or {'params': t.get('params'), 'result': t.get('output'), 'skill': t['skill']}})
    seen = {s['record'].get('_record') for s in steps}
    # Single runs not part of those pipelines, newest per skill/method.
    singles = {}
    for name, r in records.items():
        res = r.get('result') or {}
        if r.get('_record') in seen or r.get('exitCode') != 0 or res.get('type') == 'error' or r.get('via') == 'hydro-swarm':
            continue
        singles[res.get('method_id') or r.get('skill')] = r
    for key, r in singles.items():
        steps.append({'question': (r.get('run') or {}).get('questionId') or questions[0]['id'], 'step': key, 'purpose': None,
                      'capability': (r.get('capabilities') or [None])[0], 'skill': r.get('skill'), 'record': r})
    return steps


def place_where(d):
    if d.get('site'):
        return f"USGS gage {d['site']}"
    if d.get('huc'):
        return f"HUC {d['huc']}"
    b = d.get('bbox')
    if isinstance(b, dict) and b.get('west') is not None:
        return f"lon {fmt(b.get('west'))} to {fmt(b.get('east'))}, lat {fmt(b.get('south'))} to {fmt(b.get('north'))}"
    if d.get('lat') is not None:
        return f"{fmt(d.get('lat'))}, {fmt(d.get('lon'))}"
    if d.get('geometryFile'):
        return f"`{d['geometryFile']}`"
    return '—'


def places_table(domains, questions, many):
    """The study's places, and which questions use each when there are several."""
    rows = ['| Place | Location |' + (' Questions |' if many else ''), '|---|---|' + ('---|' if many else '')]
    for d in domains:
        row = f"| {d.get('name') or d.get('id')} | {place_where(d)} |"
        if many:
            used = [q['id'].upper() for q in questions if not q.get('places') or str(d.get('id')) in [str(x) for x in q['places']]]
            row += f" {', '.join(used) or '—'} |"
        rows.append(row)
    return '\n'.join(rows)


RUNNERS = ('hydro-run-python', 'hydro-run-r', 'hydro-run-node')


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


def graph():
    """Methods and references of the method graph (compute/graph/domains/*.json)."""
    methods, refs = {}, {}
    for p in sorted((COMPUTE / 'graph' / 'domains').glob('*.json')):
        d = load_json(p, {}) or {}
        methods.update(d.get('methods') or {})
        refs.update(d.get('references') or {})
    return methods, refs


def graph_method(mid, gm):
    """Label, procedure, references and function for a method id like 'gev.mle_profile@r:ismev'."""
    base, _, impl = (mid or '').partition('@')
    m = gm.get(base)
    if not m:
        return None
    pkg = impl.partition(':')[2]
    fn = next((i.get('function') for i in m.get('implementations') or [] if i.get('package') == pkg), None)
    return {'label': m.get('label') or base, 'procedure': m.get('procedure') or '', 'references': m.get('references') or [], 'function': fn or pkg}


def prose(purpose):
    """A plan step's purpose as a phrase for the paper, without the script's file contract or scope notes."""
    p = re.sub(r';\s*write\b.*$', '', purpose or '')
    return re.sub(r'\s*\([^)]*\bscope\b[^)]*\)', '', p).strip()


def md_table(cols, rows):
    return '\n'.join(['| ' + ' | '.join(str(c).replace('_', ' ') for c in cols) + ' |', '|' + '---|' * len(cols)]
                     + ['| ' + ' | '.join(fmt(x) if isinstance(x, (int, float)) else str(x) for x in row) + ' |' for row in rows])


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
    keep = {k: v for k, v in r.items() if k not in skip and not k.endswith(('_file', '_sha256'))}
    scalars = {k: v for k, v in keep.items() if isinstance(v, (int, float, str)) and len(str(v)) < 80}
    para = ('Key results: ' + '; '.join(f"{k.replace('_', ' ')} = {fmt(v)}" for k, v in list(scalars.items())[:10]) + '.') if scalars else ''
    # Nested results: a dict of values is a sentence; dicts sharing their keys
    # (one per threshold, say) and lists of rows are tables.
    nested = {k: v for k, v in keep.items() if isinstance(v, dict) and v and all(isinstance(x, (int, float, str, bool)) for x in v.values())}
    groups = {}
    for k, v in nested.items():
        groups.setdefault(tuple(v), []).append(k)
    tables = []
    for cols, keys in groups.items():
        if len(keys) == 1:
            para += f" {keys[0].replace('_', ' ').capitalize()}: " + '; '.join(f"{c.replace('_', ' ')} = {fmt(x)}" for c, x in nested[keys[0]].items()) + '.'
        else:
            tables.append((md_table([''] + list(cols), [[k] + [nested[k][c] for c in cols] for k in keys]), None))
    for k, v in keep.items():
        if isinstance(v, list) and 0 < len(v) <= 40 and all(isinstance(x, dict) for x in v):
            cols = list(v[0])
            tables.append((md_table(cols, [[x.get(c, '') for c in cols] for x in v]), k.replace('_', ' ')))
    return para.strip(), tables or None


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


# ── Facts and manuscript ───────────────────────────────────────────────────────
# The assembler no longer writes the paper's prose. It gathers what the run
# records say into a facts sheet (facts.md for the agent and the author,
# facts.json for the number check), and lays out the manuscript: the study
# area and data, methods and results sections are drafted by the agent from
# the facts, the abstract, introduction, discussion and conclusions are the
# author's, and each waits for the author's approval (Study → Manuscript).
AGENT_SLOTS = {
    'data': 'Study area and data: drafted by the agent from facts.md, approved by the author',
    'methods': 'Methods: drafted by the agent from facts.md, approved by the author',
    'results': 'Results: drafted by the agent from facts.md, approved by the author',
}
AUTHOR_SLOTS = {
    'abstract': "Abstract: the author's, written last",
    'introduction': "Introduction: the author's (motivation, prior work, gap, objective)",
    'discussion': "Discussion: the author's (interpretation against prior studies, limitations, implications)",
    'conclusions': "Conclusions: the author's",
}


def datasets_used(project):
    """Data/<dataset>/dataset.json of the study, current version first."""
    out = []
    for meta in sorted((project / 'Data').glob('*/dataset.json')):
        d = load_json(meta, {}) or {}
        ver = next((v for v in d.get('versions', []) if v.get('version') == d.get('current')), None)
        out.append({'id': d.get('id') or meta.parent.name, 'folder': f"Data/{meta.parent.name}", 'source': d.get('source'),
                    'request': d.get('request') or {}, 'version': d.get('current'), 'retrieved': (ver or {}).get('retrievedAt'),
                    'records': (ver or {}).get('records'), 'tool': (ver or {}).get('tool'), 'versions': len(d.get('versions', [])),
                    'used_by': d.get('usedBy', [])})
    return out


def method_of(s, res, params, cat, gm):
    """What a step did, as the method graph or the skill describes it."""
    mid = res.get('method_id')
    pk = {p: v for p, v in (res.get('packages') or {}).items() if v}
    if mid and mid in cat:
        m = cat[mid]
        refs = [m['citation']] if m.get('citation') and not m['citation'].startswith('http') else []
        return {'id': mid, 'label': m.get('summary') or mid, 'procedure': m.get('summary') or '', 'function': m.get('function'), 'packages': pk, 'references': refs}
    gmeth = graph_method(mid, gm) if mid else None
    if gmeth:
        return {'id': mid, 'label': gmeth['label'], 'procedure': gmeth['procedure'], 'function': gmeth['function'], 'packages': pk, 'references': gmeth['references']}
    if mid:
        return {'id': mid, 'label': prose(s['purpose']) or mid, 'procedure': '', 'function': None, 'packages': pk, 'references': []}
    man = manifest(s['skill'])
    tpl = man.get('methodsText') or ''
    return {'id': s['skill'], 'label': man.get('name') or s['skill'], 'procedure': fill(tpl, params, res) if tpl else man.get('method', ''),
            'function': None, 'packages': {}, 'references': list(man.get('references', []))}


def numbers_in(v, out):
    """Every number in a result, for the number check."""
    if isinstance(v, bool):
        return out
    if isinstance(v, (int, float)):
        if math.isfinite(v):
            out.append(v)
    elif isinstance(v, str):
        try:
            x = float(v)
            if math.isfinite(x):
                out.append(x)
        except ValueError:
            pass
    elif isinstance(v, dict):
        for x in v.values():
            numbers_in(x, out)
    elif isinstance(v, list):
        for x in v:
            numbers_in(x, out)
    return out


def build(project, out_dir, title, authors, journal):
    brief = load_json(project / 'workflow_brief.json', {}) or {}
    scope = brief.get('scope') or {}
    period = scope.get('period') or {}
    questions = study_questions(project)
    many = len(questions) > 1
    steps = latest_runs(project, questions)
    if not steps:
        fail("No successful runs recorded in .hydroclaw/ yet; run the analysis before assembling the manuscript")
    cat = catalog()
    gm, _ = graph()
    labels = capability_labels()
    rel = os.path.relpath(project, out_dir).replace('\\', '/')
    # The study's units: the user's choice, else by location as the plan uses (server/utils/layout.js).
    area = scope.get('studyArea') or {}
    units = scope.get('units') or ('us' if (area.get('sites') or area.get('site') or area.get('huc') or area.get('state')
                                            or any(re.fullmatch(r'\d{7}', str(x)) for x in area.get('stations') or [])) else 'si')
    datasets = datasets_used(project)

    cited, software, methods, figures, results, facts_steps = set(), {}, {}, [], [], []
    for s in steps:
        rec = s['record']
        params, res = rec.get('params') or {}, rec.get('result') or {}
        if rec.get('runtime'):
            software[rec['runtime']] = rec.get('runtimeVersion') or rec['runtime']
        for p, v in (res.get('packages') or {}).items():
            if v:
                software[p] = v
        cap = s['capability'] or ''
        m = method_of(s, res, params, cat, gm)
        cited.update(m['references'])
        key = m['id']
        entry = methods.setdefault(key, {**m, 'used_in': [], 'scripts': []})
        entry['used_in'].append(f"{s['question']}/{s['step']}")
        if res.get('script'):
            entry['scripts'].append(res['script'])
        para, tables = ('', None) if cap.startswith('fetch.') else result_block(s, project)
        tables = tables if isinstance(tables, list) else [(tables, None)] if tables else []
        fig = None
        if cap.startswith(('figure.', 'map.')) and res.get('output_file'):
            fig = {'id': f"fig-{s['question']}-{s['step']}".replace('_', '-'), 'path': f"{rel}/{res['output_file'].replace(chr(92), '/')}",
                   'question': s['question'], 'what': prose(s['purpose']) or labels.get(cap, 'Figure')}
            figures.append((s['question'], res['output_file'], fig['what']))
        elif para or tables:
            results.append((s['question'], prose(s['purpose']) or labels.get(cap) or str(s['step']), para, tables))
        facts_steps.append({'question': s['question'], 'step': s['step'], 'what': prose(s['purpose']) or labels.get(cap, cap), 'capability': cap,
                            'method': key, 'sentence': para, 'tables': [{'caption': c, 'markdown': t} for t, c in tables], 'figure': fig,
                            'output_folder': params.get('output_dir'), 'record': rec.get('_record'), 'numbers': numbers_in(res, [])})

    places = []
    for s in steps:
        if (s['capability'] or '') == 'map.study_area':
            places = (s['record'].get('result') or {}).get('places') or []
    decisions = [json.loads(line) for line in (project / '.hydroclaw' / 'decisions.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()] \
        if (project / '.hydroclaw' / 'decisions.jsonl').exists() else []
    commit = next((s['record'].get('hydroclawCommit') for s in steps if s['record'].get('hydroclawCommit')), None)
    bib_all = parse_bib((COMPUTE / 'references.bib').read_text(encoding='utf-8'))
    graph_refs = graph()[1]

    # facts.md: what the agent drafts from and the author checks against.
    F = [f"# Facts for: {title}", '',
         'Everything here comes from the study\'s run records. Draft the Study area and data, Methods and Results sections from it only: '
         'every number in them must appear here (converted to the study\'s units where a figure or table shows them), cite with the keys given, '
         'and describe methods as a paper does (what was done and why, the package and its citation), not where scripts or records are stored.', '',
         f"Units for the text, tables and figures: {'US customary (ft, ft³/s, in, mi²)' if units == 'us' else 'SI (m, m³/s, mm, km²)'}. "
         'Values below are as the scripts recorded them; the unit is in each name (m, cfs, cms, km2).', '',
         f"Period: {period.get('start')} to {period.get('end')}.", '']
    if many:
        F += ['## Questions', ''] + [f"- **{q['id'].upper()}** ({q.get('kind') or 'question'}): {q.get('text') or ''}" for q in questions] + ['']
    if places:
        F += ['## Places', '', md_table(['id', 'kind', 'name', 'lat', 'lon', 'basin km²'],
                                         [[p.get('id'), p.get('kind'), p.get('name'), round(p.get('lat', 0), 4), round(p.get('lon', 0), 4), p.get('basin_km2') or '']
                                          for p in places]), '']
    if datasets:
        F += ['## Datasets', '', md_table(['dataset', 'source', 'request', 'version', 'retrieved', 'records', 'used by'],
                                           [[d['id'], d['source'], ', '.join(f"{k} {v}" for k, v in d['request'].items()), d['version'],
                                             (d['retrieved'] or '')[:10], d['records'] if d['records'] is not None else '',
                                             ', '.join(f"{u['question']}/{u['step']}" for u in d['used_by'])] for d in datasets]), '']
    F += ['## Methods', '']
    for m in methods.values():
        pk = ', '.join(f"{p} {v}" for p, v in m['packages'].items())
        F += [f"### {m['label']}", '', m['procedure'] or '', '',
              f"- Implementation: {('`' + m['function'] + '`') if m['function'] else '—'}{f' ({pk})' if pk else ''}",
              f"- References: {', '.join('@' + r for r in m['references']) or '—'}",
              f"- Used in: {', '.join(sorted(set(m['used_in'])))}", '']
    if decisions:
        F += ['## Analysis decisions', ''] + [f"- {('(' + d['question'] + ') ') if d.get('question') else ''}{d['what']}" + (f" — {d['why']}" if d.get('why') else '') for d in decisions] + ['']
    F += ['## Results', '']
    for q in questions:
        mine = [x for x in facts_steps if x['question'] == q['id'] and (x['sentence'] or x['tables'] or x['figure'])]
        if not mine:
            continue
        F += [f"### {q['id'].upper()}: {q.get('text') or ''}", '']
        for x in mine:
            F += [f"#### {x['what'][:1].upper() + x['what'][1:]} ({x['step']})", '']
            if x['sentence']:
                F += [x['sentence'], '']
            for t in x['tables']:
                F += [t['markdown'], '', f": {x['what']}{f' ({t['caption']})' if t['caption'] else ''}", '']
            if x['figure']:
                F += [f"Figure `{x['figure']['id']}`: embed as `![<caption>]({x['figure']['path']}){{#{x['figure']['id']}}}`", '']
    F += ['## References available', '']
    for k in sorted(cited):
        if k in bib_all:
            who, yr = author_year(bib_all[k])
            F.append(f"- @{k}: {who} ({yr}). {bib_all[k].get('title', '').strip('{}')}")
        elif (graph_refs.get(k) or {}).get('cite'):
            F.append(f"- @{k}: {graph_refs[k]['cite']}")
    F.append('')
    facts_md = '\n'.join(F)
    facts_json = {'title': title, 'units': units, 'period': period, 'questions': questions, 'places': places, 'datasets': datasets,
                  'methods': list(methods.values()), 'steps': facts_steps, 'references': sorted(cited)}

    # The manuscript: agent-drafted and author sections as slots, availability from the records.
    qmd_path = out_dir / 'manuscript.qmd'
    slots = existing_slots(qmd_path)
    L = ['---', f'title: "{title}"', 'author:'] + [f'  - name: "{a}"' for a in (authors or ['Author Name'])]
    L += [f'date: "{date.today().isoformat()}"', 'bibliography: references.bib', 'format:', '  docx: default', '  pdf:', '    documentclass: article',
          '    cite-method: natbib', '---', '',
          '## Abstract {.unnumbered}', '', slot('abstract', slots, AUTHOR_SLOTS['abstract']), '',
          '## Introduction', '', slot('introduction', slots, AUTHOR_SLOTS['introduction']), '',
          '## Study Area and Data', '', slot('data', slots, AGENT_SLOTS['data']), '',
          '## Methods', '', slot('methods', slots, AGENT_SLOTS['methods']), '',
          '## Results', '', slot('results', slots, AGENT_SLOTS['results']), '',
          '## Discussion', '', slot('discussion', slots, AUTHOR_SLOTS['discussion']), '',
          '## Conclusions', '', slot('conclusions', slots, AUTHOR_SLOTS['conclusions']), '',
          '## Data Availability', '']
    if datasets:
        L.append('The data were retrieved from public services: ' + '; '.join(
            f"{d['source'].replace('fetch.', '')} {', '.join(str(v) for k, v in d['request'].items() if k in ('station', 'site', 'product', 'variable'))}"
            f" (retrieved {(d['retrieved'] or '')[:10]})" for d in datasets) + '. Each dataset\'s request, version and file checksums are kept with the study.')
    else:
        L.append('All inputs and their checksums are recorded with the study\'s run records.')
    L += ['', '## Software and Code Availability', '']
    L.append('Analyses were run with HydroClaw' + (f" (commit {commit[:10]})" if commit else '') + ' using '
             + ', '.join(f"{k} {v}" if k not in ('python', 'r', 'node') else str(v) for k, v in software.items()) + '. '
             + 'Each result links to the exact script and package versions in its run record (`.hydroclaw/runs/`); the scripts are in `.hydroclaw/scripts/`.')
    repro = reproduction_rows(project)
    if repro:
        L += ['', '## Appendix: Reproduction of Published Values', '',
              '| Quantity | Published | Reproduced | Tolerance | Match |', '|---|---:|---:|---:|---|']
        L += [f"| {r['label']} | {fmt(r['expected'])} | {fmt(r['got'])} | {fmt(r['tolerance'])} | {'yes' if r['pass'] else 'no'} |" for r in repro]
        L += ['', ': Reproduction of published values', '']
    L += ['', '## References', '', '::: {#refs}', ':::', '']
    return '\n'.join(L), cited, figures, results, (facts_md, facts_json)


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


def misc_entry(key, ref):
    m = re.match(r'(.+?)\.?\s*\((\d{4})\)\.\s*(.+)', ref['cite'])
    who, year, title = (m.group(1), m.group(2), m.group(3).rstrip('.')) if m else (key, '', ref['cite'])
    raw = (f"@misc{{{key},\n  author = {{{{{who}}}}},\n  year = {{{year}}},\n  title = {{{title}}}"
           + (f",\n  howpublished = {{\\url{{{ref['url']}}}}}" if ref.get('url') else '') + '\n}')
    return {'kind': 'misc', 'raw': raw, 'author': f"{{{who}}}", 'year': year, 'title': title}


def write_bib(cited, out_dir, slot_text=''):
    master = parse_bib((COMPUTE / 'references.bib').read_text(encoding='utf-8'))
    # Entries the author/agent added for the narrative are kept across re-assembly.
    existing = parse_bib((out_dir / 'references.bib').read_text(encoding='utf-8')) if (out_dir / 'references.bib').exists() else {}
    added = {k: v for k, v in existing.items() if k not in master}
    cited = set(cited) | set(re.findall(r'@([A-Za-z0-9_]+)', slot_text))
    used = {k: master[k] for k in sorted(cited) if k in master}
    used.update({k: v for k, v in added.items()})
    missing = sorted(k for k in cited if k not in master and k not in added)
    # Data services in the method graph have a citation but no BibTeX entry.
    graph_refs = graph()[1]
    for k in missing:
        if (graph_refs.get(k) or {}).get('cite'):
            used[k] = misc_entry(k, graph_refs[k])
    missing = [k for k in missing if k not in used]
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

    qmd, cited, figures, results, (facts_md, facts_json) = build(project, out_dir, title, authors, journal)
    (out_dir / 'facts.md').write_text(facts_md, encoding='utf-8')
    (out_dir / 'facts.json').write_text(json.dumps(facts_json, indent=1, default=str), encoding='utf-8')
    slot_text = '\n'.join(v for v in existing_slots(out_dir / 'manuscript.qmd').values() if not v.startswith('*['))
    used, missing = write_bib(cited, out_dir, slot_text)
    (out_dir / 'manuscript.qmd').write_text(qmd, encoding='utf-8')
    fmt_note = {'agu': '# AGU: quarto add quarto-journals/agu, then use format: agu-pdf',
                'copernicus': '# Copernicus (HESS/NHESS): quarto add quarto-journals/copernicus, then use format: copernicus-pdf'}.get(journal, '')
    (out_dir / '_quarto.yml').write_text(f"project:\n  type: default\n{fmt_note}\n", encoding='utf-8')
    emit(type='progress', message=f"facts.md: {len(results)} results, {len(figures)} figures, {len(used)} references; manuscript.qmd laid out")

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
    for_agent = [k for k in todo if k in AGENT_SLOTS]
    emit(type='complete', output_file=str((out_dir / 'manuscript.qmd').relative_to(project)),
         outputs=[str((out_dir / f).relative_to(project)) for f in ('manuscript.qmd', 'facts.md', 'facts.json', 'references.bib')] + rendered,
         result_sections=[h for _, h, _, _ in results], figures=[f for _, f, _ in figures], references=sorted(used),
         unresolved_citations=missing, slots_to_write=todo, agent_sections_to_draft=for_agent, author_sections_open=[k for k in todo if k not in AGENT_SLOTS], notes=notes,
         claim_result={'all_citations_resolved': not missing, 'has_results': bool(results), 'narrative_complete': not todo})


if __name__ == '__main__':
    main()
