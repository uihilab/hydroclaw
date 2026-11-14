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
from datetime import date, datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
COMPUTE = HERE.parent.parent
SKILLS = COMPUTE / 'skills'
sys.path.insert(0, str(HERE))
import apa  # noqa: E402  APA 7 citations and references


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
    methods, refs, _ = graph_all()
    return methods, refs


def graph_all():
    """Methods, references and datasets of the method graph, with the user and project layers."""
    methods, refs, datasets = {}, {}, {}
    roots = [COMPUTE / 'graph' / 'domains', Path.home() / '.hydroclaw' / 'graph' / 'domains', Path.cwd() / '.hydroclaw' / 'graph' / 'domains']
    for root in roots:
        try:
            files = sorted(root.glob('*.json')) if root.is_dir() else []
        except OSError:
            files = []
        for p in files:
            d = load_json(p, {}) or {}
            methods.update(d.get('methods') or {})
            refs.update(d.get('references') or {})
            datasets.update(d.get('datasets') or {})
    return methods, refs, datasets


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


def graph_dataset_for(source, request, gds):
    """The method-graph dataset a retrieval came from: the one the request names, else the one
    whose fetch capability and fetch parameters match the request. None when it cannot be told."""
    if request.get('dataset') in gds:
        return request['dataset']
    # The fetch skill's defaults complete the request (e.g. the parameter code it asks for by default).
    request = {**fetch_defaults(source), **request}
    cands = []
    for gid, g in gds.items():
        if g.get('fetch') != source:
            continue
        fp = g.get('fetchParams') or {}
        if any(k in request and str(request[k]) != str(v) for k, v in fp.items()):
            continue
        cands.append((sum(1 for k in fp if k in request), gid))
    if not cands:
        return None
    best = max(c[0] for c in cands)
    top = [gid for n, gid in cands if n == best]
    if len(top) == 1:
        return top[0]
    # Several datasets fit equally: usable only when they share their references.
    refsets = {tuple(sorted(gds[g].get('references') or [])) for g in top}
    return top[0] if len(refsets) == 1 else None


_FETCH_DEFAULTS = None


def fetch_defaults(capability):
    """Default params of the one fetch skill that provides a capability ({} when none or several)."""
    global _FETCH_DEFAULTS
    if _FETCH_DEFAULTS is None:
        _FETCH_DEFAULTS = {}
        for f in SKILLS.glob('*/skill.json'):
            m = load_json(f, {}) or {}
            for c in m.get('capabilities') or []:
                _FETCH_DEFAULTS.setdefault(c, []).append((m.get('params') or {}).get('defaults') or {})
    found = _FETCH_DEFAULTS.get(capability) or []
    return {k: v for k, v in found[0].items() if k != 'output_dir'} if len(found) == 1 else {}


def datasets_used(project, gds=None):
    """Data/<dataset>/dataset.json of the study, current version first, with the method-graph
    dataset it came from (label, provider, license and the references that cite it)."""
    gds = gds if gds is not None else graph_all()[2]
    out = []
    for meta in sorted((project / 'Data').glob('*/dataset.json')):
        d = load_json(meta, {}) or {}
        ver = next((v for v in d.get('versions', []) if v.get('version') == d.get('current')), None)
        request = d.get('request') or {}
        gid = graph_dataset_for(d.get('source'), request, gds)
        g = gds.get(gid) or {}
        out.append({'id': d.get('id') or meta.parent.name, 'folder': f"Data/{meta.parent.name}", 'source': d.get('source'),
                    'request': request, 'version': d.get('current'), 'retrieved': (ver or {}).get('retrievedAt'),
                    'records': (ver or {}).get('records'), 'period': (ver or {}).get('period'), 'tool': (ver or {}).get('tool'),
                    'versions': len(d.get('versions', [])), 'used_by': d.get('usedBy', []),
                    'graph_id': gid, 'label': g.get('label') or d.get('label'), 'provider': g.get('provider') or d.get('provider'),
                    'license': g.get('license'), 'references': list(g.get('references') or d.get('references') or []),
                    'resolution': (g.get('coverage') or {}).get('resolution')})
    return out


# ── Software citations ─────────────────────────────────────────────────────────
def _people_from_text(text):
    """'Jane Doe [aut, cre], John Roe [aut]' or 'The pandas Development Team' -> BibTeX author field."""
    text = re.sub(r'<[^>]*>|\([^)]*\)', '', text or '').strip()
    if not text:
        return ''
    chunks = [c.strip() for c in re.split(r',(?![^\[]*\])|\band\b', text) if c.strip()]
    names = []
    for c in chunks:
        roles = re.search(r'\[([^\]]*)\]', c)
        if roles and 'aut' not in roles.group(1) and 'cre' not in roles.group(1):
            continue
        c = re.sub(r'\[[^\]]*\]', '', c).strip()
        if not c or '@' in c:
            continue
        words = c.split()
        group = len(words) > 3 or any(w.lower() in ('team', 'developers', 'contributors', 'project', 'inc', 'inc.', 'foundation', 'core') for w in words)
        names.append('{' + c + '}' if group or len(words) == 1 else f"{words[-1]}, {' '.join(words[:-1])}")
    return ' and '.join(names[:20])


def python_package_entry(name, version):
    try:
        from importlib import metadata
        m = metadata.metadata(name)
    except Exception:
        m = None
    author = ''
    url = f"https://pypi.org/project/{name}/"
    if m is not None:
        author = m.get('Author') or ''
        if not author and m.get('Author-email'):
            author = re.sub(r'<[^>]*>', '', m.get('Author-email')).strip().strip('"')
        if not author:
            author = m.get('Maintainer') or re.sub(r'<[^>]*>', '', m.get('Maintainer-email') or '').strip().strip('"')
        for pu in m.get_all('Project-URL') or []:
            label, _, link = pu.partition(',')
            if label.strip().lower() in ('homepage', 'home', 'source', 'repository', 'documentation') and link.strip():
                url = link.strip()
                break
        else:
            url = (m.get('Home-page') or '').strip() or url
    return {'kind': 'software', 'author': _people_from_text(author) or '{' + f"{name} developers" + '}', 'title': name,
            'version': version, 'url': url, 'year': ''}


def r_package_entry(name, version):
    desc = {}
    for lib in (COMPUTE / '.Rlib', ):
        p = lib / name / 'DESCRIPTION'
        if p.exists():
            key = None
            for line in p.read_text(encoding='utf-8', errors='replace').splitlines():
                if re.match(r'^[A-Za-z@/.]+:', line):
                    key, _, val = line.partition(':')
                    desc[key] = val.strip()
                elif key:
                    desc[key] += ' ' + line.strip()
    year = (re.search(r'(\d{4})', desc.get('Date/Publication', '') or desc.get('Date', '') or '') or [None, ''])[1] if desc else ''
    url = (desc.get('URL', '').split(',')[0].strip() if desc.get('URL') else '') or f"https://CRAN.R-project.org/package={name}"
    author = desc.get('Author', '')
    if not author and desc.get('Authors@R'):
        author = ', '.join(f"{g} {f}" for g, f in re.findall(r'person\(\s*"([^"]+)"\s*,\s*"([^"]+)"[^)]*role\s*=\s*c?\(?[^)]*"(?:aut|cre)"', desc['Authors@R']))
    return {'kind': 'software', 'author': _people_from_text(author) or '{' + f"{name} developers" + '}', 'title': f"{name}: {desc.get('Title', '').strip()}".rstrip(': '),
            'version': version, 'url': url, 'year': year}


def software_key(name):
    return 'pkg_' + re.sub(r'[^A-Za-z0-9]+', '_', name).strip('_')


RUNTIME_NAMES = {'python': 'Python', 'r': 'R', 'node': 'Node.js'}
BASE_R = {'base', 'stats', 'utils', 'graphics', 'grDevices', 'methods', 'datasets', 'tools', 'parallel', 'grid', 'splines', 'stats4', 'tcltk', 'compiler'}


def method_of(s, res, params, cat, gm):
    """What a step did, as the method graph or the skill describes it. 'origin' says whether the
    method is established (cited) or was developed for this study (described in full, no citation)."""
    mid = res.get('method_id')
    pk = {p: v for p, v in (res.get('packages') or {}).items() if v}
    if mid and mid in cat:
        m = cat[mid]
        refs = [m['citation']] if m.get('citation') and not m['citation'].startswith('http') else []
        return {'id': mid, 'label': m.get('summary') or mid, 'procedure': m.get('summary') or '', 'function': m.get('function'), 'packages': pk,
                'references': refs, 'origin': 'established' if refs else 'developed for this study'}
    gmeth = graph_method(mid, gm) if mid else None
    if gmeth:
        return {'id': mid, 'label': gmeth['label'], 'procedure': gmeth['procedure'], 'function': gmeth['function'], 'packages': pk,
                'references': gmeth['references'], 'origin': 'established' if gmeth['references'] else 'developed for this study'}
    if mid:
        return {'id': mid, 'label': prose(s['purpose']) or mid, 'procedure': '', 'function': None, 'packages': pk, 'references': [],
                'origin': 'developed for this study'}
    man = manifest(s['skill'])
    tpl = man.get('methodsText') or ''
    refs = list(man.get('references', []))
    origin = 'established' if refs else 'developed for this study'
    if man.get('induced') and not man.get('validation'):
        origin += ' (implemented for this study, not yet validated against published values)'
    return {'id': s['skill'], 'label': man.get('name') or s['skill'], 'procedure': fill(tpl, params, res) if tpl else man.get('method', ''),
            'function': None, 'packages': {}, 'references': refs, 'origin': origin}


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


def build(project, out_dir, title, authors, journal, target_words=10000):
    brief = load_json(project / 'workflow_brief.json', {}) or {}
    scope = brief.get('scope') or {}
    period = scope.get('period') or {}
    questions = study_questions(project)
    many = len(questions) > 1
    steps = latest_runs(project, questions)
    if not steps:
        fail("No successful runs recorded in .hydroclaw/ yet; run the analysis before assembling the manuscript")
    cat = catalog()
    gm, graph_refs, gds = graph_all()
    labels = capability_labels()
    rel = os.path.relpath(project, out_dir).replace('\\', '/')
    # The study's units: the user's choice, else by location as the plan uses (server/utils/layout.js).
    area = scope.get('studyArea') or {}
    units = scope.get('units') or ('us' if (area.get('sites') or area.get('site') or area.get('huc') or area.get('state')
                                            or any(re.fullmatch(r'\d{7}', str(x)) for x in area.get('stations') or [])) else 'si')
    datasets = datasets_used(project, gds)

    cited, runtimes, packages, methods, figures, results, facts_steps = set(), {}, {}, {}, [], [], []
    for s in steps:
        rec = s['record']
        params, res = rec.get('params') or {}, rec.get('result') or {}
        runtime = (rec.get('runtime') or '').lower()
        if runtime:
            v = re.search(r'\d+\.\d+(?:\.\d+)?', str(rec.get('runtimeVersion') or ''))
            runtimes[runtime] = v.group(0) if v else runtimes.get(runtime, '')
        for p, v in (res.get('packages') or {}).items():
            if v and not (runtime == 'r' and p in BASE_R):
                packages[p] = (runtime or 'python', v)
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

    # ── The bibliography (APA 7): methods, datasets, software, and what the author added ──
    dataset_keys = {k for d in datasets for k in d['references']}
    cited |= dataset_keys
    software = software_entries(runtimes, packages, commit)
    B = bibliography(out_dir, graph_refs, software, dataset_keys, datasets)
    cited |= set(software)

    # facts.md: what the sections are drafted from and the author checks against.
    budget = length_budget(target_words)
    F = [f"# Facts for: {title}", '',
         'Everything here comes from the study\'s run records. Every number in the manuscript must appear here (converted to the study\'s units '
         'where needed). Cite with the keys given; the paper is formatted in APA Style (7th edition).', '',
         '## Study', '',
         f"- Title: {title}",
         f"- Units for the text, tables and figures: {'US customary (ft, ft³/s, in, mi²)' if units == 'us' else 'SI (m, m³/s, mm, km²)'}. "
         'Values below are as the scripts recorded them; the unit is in each name (m, cfs, cms, km2).',
         f"- Period: {period.get('start')} to {period.get('end')}.",
         f"- Journal template: {journal}.",
         f"- Target length of the main text: about {target_words:,} words (abstract to conclusions, without references, tables and captions).", '',
         md_table(['section', 'slot', 'target words'], [[lab, sid, f"{n:,}"] for sid, lab, n in budget]), '']
    if many:
        F += ['## Questions', ''] + [f"- **{q['id'].upper()}** ({q.get('kind') or 'question'}): {q.get('text') or ''}" for q in questions] + ['']
    else:
        F += ['## Questions', '', f"- **Q1**: {questions[0].get('text') or title}", '']
    if places:
        F += ['## Places', '', md_table(['id', 'kind', 'name', 'lat', 'lon', 'basin km²'],
                                         [[p.get('id'), p.get('kind'), p.get('name'), round(p.get('lat', 0), 4), round(p.get('lon', 0), 4), p.get('basin_km2') or '']
                                          for p in places]), '']
    if datasets:
        F += ['## Datasets', '', md_table(['dataset', 'product', 'provider', 'request', 'period', 'retrieved', 'records', 'cite as', 'used by'],
                                           [[d['id'], d['label'] or d['source'], d['provider'] or '—', request_text(d['request']), period_text(d['period']),
                                             (d['retrieved'] or '')[:10], d['records'] if d['records'] is not None else '',
                                             '; '.join('@' + k for k in d['references']) or 'no citation recorded',
                                             ', '.join(f"{u['question']}/{u['step']}" for u in d['used_by'])] for d in datasets]), '']
        F += ['## Data citations', '',
              'Cite each dataset where it is described (Study area and data) with its key. Rendered citations (APA 7):', '']
        seen = set()
        for d in datasets:
            sig = (d['label'] or d['source'], tuple(d['references']))
            if sig in seen:
                continue
            seen.add(sig)
            if d['references']:
                F.append(f"- {d['label'] or d['source']} ({d['provider'] or 'provider not recorded'}): "
                         + '; '.join(f"@{k} → {B.intext([k])}" for k in d['references'] if B.has(k))
                         + (f". License: {d['license']}." if d.get('license') else ''))
            else:
                F.append(f"- {d['label'] or d['source']}: no citation recorded in the method graph. Ask the author for the dataset's citation; do not invent one.")
        F.append('')
    F += ['## Methods', '']
    for m in methods.values():
        pk = ', '.join(f"{p} {v}" for p, v in m['packages'].items())
        refs = [r for r in m['references'] if B.has(r)]
        F += [f"### {m['label']}", '', m['procedure'] or '', '',
              f"- Origin: {m['origin']}",
              f"- Implementation: {('`' + m['function'] + '`') if m['function'] else '—'}{f' ({pk})' if pk else ''}",
              f"- References: {'; '.join(f'@{r} → {B.intext([r])}' for r in refs) if refs else 'none: developed for this study. Describe it fully (what it computes, inputs, steps, parameters, outputs); no citation is needed.'}",
              f"- Used in: {', '.join(sorted(set(m['used_in'])))}", '']
    if decisions:
        F += ['## Analysis decisions', ''] + [f"- {('(' + d['question'] + ') ') if d.get('question') else ''}{d['what']}" + (f" — {d['why']}" if d.get('why') else '') for d in decisions] + ['']
    F += ['## Software', '', 'Cite software in Methods where it is used, and in the availability statements. Rendered citations (APA 7):', '']
    for k, e in software.items():
        F.append(f"- {e['title'].split(':')[0]} {e.get('version') or ''}".rstrip() + f": @{k} → {B.intext([k])}")
    F.append('')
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
                F += [f"Figure `{x['figure']['id']}`: embed as `![<caption>]({x['figure']['path']}){{#{x['figure']['id']}}}`; refer to it as `@{x['figure']['id']}`", '']
    F += ['## References available', '',
          'Key, in-text forms (parenthetical; narrative), and the APA 7 reference. Other works must be verified and added to Reporting/paper/references.bib before they are cited.', '']
    for k in B.ordered(cited):
        F.append(f"- @{k}: {B.intext([k])}; {B.narrative(k)}. {B.reference_text(k)}")
    F.append('')
    facts_md = '\n'.join(F)
    facts_json = {'title': title, 'units': units, 'period': period, 'questions': questions, 'places': places, 'datasets': datasets,
                  'methods': list(methods.values()), 'steps': facts_steps, 'references': sorted(cited),
                  'assembledAt': datetime.now(timezone.utc).isoformat(), 'targetWords': target_words,
                  'length': {sid: n for sid, _, n in budget}}

    # The manuscript: agent-drafted and author sections as slots, availability from the records.
    qmd_path = out_dir / 'manuscript.qmd'
    slots = existing_slots(qmd_path)
    L = ['---', f'title: "{title}"', 'author:'] + [f'  - name: "{a}"' for a in (authors or ['Author Name'])]
    L += [f'date: "{date.today().isoformat()}"', 'bibliography: references.bib', 'csl: apa.csl', 'link-citations: true',
          'format:', '  docx: default', '  pdf:', '    documentclass: article', '---', '',
          '## Abstract {.unnumbered}', '', slot('abstract', slots, AUTHOR_SLOTS['abstract']), '',
          '## Introduction', '', slot('introduction', slots, AUTHOR_SLOTS['introduction']), '',
          '## Study Area and Data', '', slot('data', slots, AGENT_SLOTS['data']), '',
          '## Methods', '', slot('methods', slots, AGENT_SLOTS['methods']), '',
          '## Results', '', slot('results', slots, AGENT_SLOTS['results']), '',
          '## Discussion', '', slot('discussion', slots, AUTHOR_SLOTS['discussion']), '',
          '## Conclusions', '', slot('conclusions', slots, AUTHOR_SLOTS['conclusions']), '',
          '## Data Availability', '', data_availability(datasets, B), '',
          '## Software and Code Availability', '', software_availability(software, runtimes, packages, commit), '']
    repro = reproduction_rows(project)
    if repro:
        L += ['## Appendix: Reproduction of Published Values', '',
              '| Quantity | Published | Reproduced | Tolerance | Match |', '|---|---:|---:|---:|---|']
        L += [f"| {r['label']} | {fmt(r['expected'])} | {fmt(r['got'])} | {fmt(r['tolerance'])} | {'yes' if r['pass'] else 'no'} |" for r in repro]
        L += ['', ': Reproduction of published values', '']
    L += ['## References', '', '::: {#refs}', ':::', '']
    return '\n'.join(L), cited, figures, results, (facts_md, facts_json), B


LENGTH_SHARE = [('abstract', 'Abstract', 0.025), ('introduction', 'Introduction', 0.14), ('data', 'Study area and data', 0.11),
                ('methods', 'Methods', 0.25), ('results', 'Results', 0.24), ('discussion', 'Discussion', 0.195), ('conclusions', 'Conclusions', 0.04)]


def length_budget(total):
    """Words per section for a main text of about `total` words; the abstract stays within 150–300."""
    out = []
    for sid, label, share in LENGTH_SHARE:
        n = int(round(total * share / 50.0) * 50)
        if sid == 'abstract':
            n = min(max(n, 150), 300)
        out.append((sid, label, n))
    return out


def request_text(req):
    keep = {k: v for k, v in (req or {}).items() if k not in ('crs',)}
    parts = []
    for k, v in keep.items():
        if isinstance(v, dict):
            v = ', '.join(f"{a} {b}" for a, b in v.items())
        elif isinstance(v, list):
            v = ', '.join(str(x) for x in v[:8]) + (' …' if len(v) > 8 else '')
        parts.append(f"{k} {v}")
    return '; '.join(parts)


def period_text(p):
    if isinstance(p, dict):
        return f"{p.get('start', '')} to {p.get('end', '')}".strip()
    return str(p or '')


def places_of(req):
    """The stations, sites or area a request covered, as a phrase."""
    for k in ('stations', 'sites', 'station', 'site', 'gage', 'gauge', 'station_id', 'site_no'):
        v = req.get(k)
        if v:
            ids = [str(x) for x in (v if isinstance(v, list) else str(v).split(','))]
            ids = [i.strip() for i in ids if i.strip() and not i.strip().startswith(('scope.', '{'))]
            if ids:
                word = 'station' if 'station' in k or 'gauge' in k else 'site'
                shown = ids[:6]
                return f"{word}{'s' if len(ids) > 1 else ''} {', '.join(shown[:-1]) + (' and ' if len(shown) > 1 else '') + shown[-1]}" + (f" and {len(ids) - 6} more" if len(ids) > 6 else '')
    if req.get('huc'):
        return f"hydrologic unit {req['huc']}"
    if req.get('bbox'):
        return 'the study area'
    return ''


def ids_of(req):
    for k in ('stations', 'sites', 'station', 'site', 'gage', 'gauge', 'station_id', 'site_no'):
        v = req.get(k)
        if v:
            ids = [str(x).strip() for x in (v if isinstance(v, list) else str(v).split(','))]
            return ('station' if ('station' in k or 'gauge' in k) else 'site'), [i for i in ids if i and not i.startswith(('scope.', '{'))]
    return None, []


def series(items):
    items = list(items)
    if len(items) <= 2:
        return ' and '.join(items)
    return ', '.join(items[:-1]) + ', and ' + items[-1]


def data_availability(datasets, B):
    if not datasets:
        return 'All inputs used in this study, with their checksums, are archived with the study materials.'
    groups = {}
    for d in datasets:
        groups.setdefault((d['label'] or d['source'], d['provider'] or '', tuple(d['references'])), []).append(d)
    sentences = []
    for (label, provider, refs), ds in groups.items():
        word, ids, areas = None, [], set()
        for d in ds:
            w, i = ids_of(d['request'])
            if i:
                word = word or w
                ids += [x for x in i if x not in ids]
            elif places_of(d['request']):
                areas.add(places_of(d['request']))
        where = ''
        if ids:
            shown = ids[:8]
            where = f" for {word}{'s' if len(ids) > 1 else ''} {series(shown)}" + (f" and {len(ids) - 8} others" if len(ids) > 8 else '')
        elif areas:
            where = ' for ' + series(sorted(areas))
        retrieved = sorted({(d['retrieved'] or '')[:10] for d in ds if d['retrieved']})
        cite = f" [{'; '.join('@' + k for k in refs)}]" if refs else ''
        source = provider or 'their provider'
        if provider and ' ' in provider and not provider.lower().startswith('the '):
            source = 'the ' + provider
        name = label if refs or provider else f"Data retrieved with {label}"
        s = f"{name[:1].upper() + name[1:]}{where} are available from {source}{cite}"
        s += f" (accessed {apa.long_date(retrieved[-1])})." if retrieved else '.'
        lic = next((d['license'] for d in ds if d.get('license')), None)
        if lic:
            s += f" License: {lic}."
        sentences.append(s)
    sentences.append('The exact requests, versions, and file checksums of every dataset are archived with the study materials.')
    return ' '.join(sentences)


def software_entries(runtimes, packages, commit):
    """APA software references for the runtimes, packages, and HydroClaw itself (keys pkg_*, HydroClaw)."""
    out = {}
    if 'python' in runtimes:
        out['pkg_python'] = {'kind': 'software', 'author': '{Python Software Foundation}', 'title': 'Python', 'version': runtimes['python'],
                             'url': 'https://www.python.org/', 'year': ''}
    if 'r' in runtimes:
        out['pkg_R'] = {'kind': 'software', 'author': '{R Core Team}', 'title': 'R: A language and environment for statistical computing',
                        'version': runtimes['r'], 'publisher': 'R Foundation for Statistical Computing', 'url': 'https://www.R-project.org/', 'year': ''}
    if 'node' in runtimes:
        out['pkg_node'] = {'kind': 'software', 'author': '{OpenJS Foundation}', 'title': 'Node.js', 'version': runtimes['node'],
                           'url': 'https://nodejs.org/', 'year': ''}
    for name, (runtime, version) in sorted(packages.items(), key=lambda kv: kv[0].lower()):
        out[software_key(name)] = r_package_entry(name, version) if runtime == 'r' else python_package_entry(name, version)
    out['HydroClaw'] = {'kind': 'software', 'author': 'Erazo Ramirez, Carlos and Demir, Ibrahim', 'title': 'HydroClaw',
                        'version': commit[:10] if commit else '', 'url': 'https://github.com/uihilab/hydroclaw',
                        'year': str(date.today().year)}
    return out


def software_availability(software, runtimes, packages, commit):
    rt = [f"{RUNTIME_NAMES.get(r, r)} {v}".strip() + f" [@{'pkg_R' if r == 'r' else 'pkg_' + r}]" for r, v in runtimes.items() if r in RUNTIME_NAMES]
    pk = [f"{name} {version} [@{software_key(name)}]" for name, (_, version) in sorted(packages.items(), key=lambda kv: kv[0].lower())]
    text = 'The analyses were run in ' + (series(rt) if rt else 'the runtimes recorded with each result')
    text += (f" with the packages {series(pk)}." if pk else '.')
    text += (' The workflow was planned, run, and recorded with HydroClaw [@HydroClaw]'
             + (f" (commit {commit[:10]})" if commit else '') + '. The script, package versions, inputs, and checksums behind every '
             'result are archived with the study materials.')
    return text


def bibliography(out_dir, graph_refs, software, dataset_keys, datasets):
    """Every work the paper may cite: the verified bibliography, the method graph's references,
    software, and the entries the author or agent added to Reporting/paper/references.bib."""
    master = parse_bib((COMPUTE / 'references.bib').read_text(encoding='utf-8'))
    existing = parse_bib((out_dir / 'references.bib').read_text(encoding='utf-8')) if (out_dir / 'references.bib').exists() else {}
    entries = {k: v for k, v in existing.items() if not k.startswith('pkg_') and k != 'HydroClaw'}
    entries.update({k: apa.from_apa_string(k, v) for k, v in graph_refs.items() if v.get('cite') and k not in master})
    entries.update(master)
    entries.update(software)
    # Datasets change over time: their reference gives the date they were retrieved (APA 7, 10.9).
    for d in datasets:
        for k in d['references']:
            if k in entries and d.get('retrieved'):
                entries[k] = {**entries[k], 'urldate': max(entries[k].get('urldate', ''), d['retrieved'][:10])}
    return apa.Bibliography(entries, dataset_keys=dataset_keys, software_keys=set(software))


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


CITE_KEY = r'@([A-Za-z0-9_]+)(?![\w-])'


def cited_in(text):
    """Citation keys used in the manuscript text (not figure or table cross-references)."""
    keys = set()
    for m in re.finditer(r'(?<![\w.])@([A-Za-z0-9_]+)(?![\w-])', text):
        keys.add(m.group(1))
    return keys


def write_bib(B, cited, out_dir, text=''):
    """references.bib for Quarto (BibLaTeX types dataset and software, read by apa.csl): every
    work cited by the facts, the availability statements, or the written sections."""
    master_raw = parse_bib((COMPUTE / 'references.bib').read_text(encoding='utf-8'))
    keys = set(cited) | cited_in(text)
    used, missing, out = [], [], []
    for k in sorted(keys):
        if not B.has(k):
            missing.append(k)
            continue
        e = B.e[k]
        if k in master_raw and e.get('kind') not in ('dataset', 'software') and 'urldate' not in e:
            out.append(master_raw[k]['raw'])
        else:
            out.append(apa.bibtex(k, e))
        used.append(k)
    (out_dir / 'references.bib').write_text('\n\n'.join(out) + '\n', encoding='utf-8')
    return used, missing


# ── Direct renderers (used when Quarto isn't installed): APA 7 citations ──────
def md_blocks(qmd):
    body = qmd.split('---', 2)[2] if qmd.startswith('---') else qmd
    body = re.sub(r'<!-- /?SLOT:\w+ -->\n?', '', body)
    return [b for b in re.split(r'\n\s*\n', body) if b.strip()]


def crossref_numbers(qmd):
    """Figure and table numbers by order of appearance ({#fig-…}, {#tbl-…})."""
    nums, count = {}, {'fig': 0, 'tbl': 0}
    for m in re.finditer(r'\{#((fig|tbl)-[\w-]+)\}', qmd):
        if m.group(1) not in nums:
            count[m.group(2)] += 1
            nums[m.group(1)] = count[m.group(2)]
    return nums


def apa_text(text, B, nums):
    """Pandoc citations and cross-references to APA 7 text: [@a; @b] -> (A, 2001; B & C, 1998); @a -> A (2001); @fig-x -> Figure 1."""
    def xref(ref):
        kind = 'Figure' if ref.startswith('fig-') else 'Table'
        return f"{kind} {nums.get(ref, '?')}"

    def group(m):
        inner = m.group(1)
        if not re.search(r'@[\w-]', inner):
            return m.group(0)
        parts = [p.strip() for p in inner.split(';')]
        refs = [re.match(r'^-?@((?:fig|tbl)-[\w-]+)$', p) for p in parts]
        if all(refs):
            return '(' + ', '.join(xref(r.group(1)) for r in refs) + ')'
        plain = [re.fullmatch(r'-?@([A-Za-z0-9_]+)', p) for p in parts]
        if all(plain):
            if any(p.startswith('-@') for p in parts):     # [-@key]: year only
                return '(' + '; '.join(B.year(x.group(1)) if B.has(x.group(1)) else x.group(1) for x in plain) + ')'
            return B.intext([x.group(1) for x in plain])
        items = []
        for p in parts:
            mm = re.match(r'^(.*?)-?@([A-Za-z0-9_]+)(.*)$', p)
            if not mm:
                items.append(p)
                continue
            pre, k, post = mm.group(1).strip(), mm.group(2), mm.group(3).strip().lstrip(',').strip()
            item = B.parenthetical_item(k) if B.has(k) else k
            items.append(' '.join(x for x in (pre, item) if x) + (f", {post}" if post else ''))
        return '(' + '; '.join(items) + ')'

    text = re.sub(r'\[([^\[\]]*@[^\[\]]*)\]', group, text)
    text = re.sub(r'(?<![\w.])@((?:fig|tbl)-[\w-]+)', lambda m: xref(m.group(1)), text)
    return re.sub(r'(?<![\w.])@([A-Za-z0-9_]+)(?![\w-])', lambda m: B.narrative(m.group(1)) if B.has(m.group(1)) else m.group(0), text)


def inline_runs(text):
    """Markdown emphasis to (text, bold, italic, code) runs."""
    out = []
    for part in re.split(r'(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`)', text):
        if not part:
            continue
        if part.startswith('**'):
            out.append((part[2:-2], True, False, False))
        elif part.startswith('`'):
            out.append((part[1:-1], False, False, True))
        elif (part.startswith('*') or part.startswith('_')) and len(part) > 2:
            out.append((part[1:-1], False, True, False))
        else:
            out.append((part, False, False, False))
    return out


def render_docx(qmd, B, title, authors, out_dir, project):
    from docx import Document
    from docx.shared import Inches, Pt
    doc = Document()
    doc.styles['Normal'].font.name = 'Times New Roman'
    doc.styles['Normal'].font.size = Pt(12)
    doc.add_heading(title, 0)
    doc.add_paragraph(', '.join(authors or []))
    nums = crossref_numbers(qmd)
    cited = cited_in(qmd)

    def para(text, style=None):
        p = doc.add_paragraph(style=style)
        for t, bold, italic, code in inline_runs(apa_text(text, B, nums)):
            r = p.add_run(t)
            r.bold, r.italic = bold, italic
            if code:
                r.font.name = 'Consolas'
        return p

    for b in md_blocks(qmd):
        b = b.strip()
        if b.startswith('::: {#refs}') or b == ':::':
            continue
        if b.startswith('#'):
            level = len(b) - len(b.lstrip('#'))
            heading = re.sub(r'\s*\{[^}]*\}$', '', b.lstrip('#').strip())
            doc.add_heading(heading, min(max(level - 1, 1), 3))
            if heading == 'References':
                for k in B.ordered(cited):
                    p = doc.add_paragraph()
                    p.paragraph_format.left_indent = Inches(0.5)
                    p.paragraph_format.first_line_indent = Inches(-0.5)
                    for t, italic in B.reference(k):
                        p.add_run(t).italic = italic
            continue
        m = re.match(r'!\[(.*?)\]\((.*?)\)(\{#([\w-]+)\})?', b)
        if m:
            img = (out_dir / m.group(2)).resolve()
            if img.exists():
                doc.add_picture(str(img), width=Inches(6))
            n = nums.get(m.group(4) or '', None)
            p = para(m.group(1))
            if n:
                p.runs[0].text = f"Figure {n}. " + p.runs[0].text if p.runs else f"Figure {n}."
            continue
        if b.startswith('|'):
            lines = [l for l in b.splitlines() if l.startswith('|') and not re.match(r'^\|[\s:|-]+\|$', l)]
            cap = [l for l in b.splitlines() if l.startswith(': ')]
            if cap:
                para(cap[0][2:])
            cells = [[c.strip() for c in l.strip('|').split('|')] for l in lines]
            t = doc.add_table(rows=len(cells), cols=max(len(r) for r in cells))
            t.style = 'Table Grid'
            for i, row in enumerate(cells):
                for j, c in enumerate(row):
                    t.cell(i, j).text = apa_text(re.sub(r'[*`]', '', c), B, nums)
            continue
        if b.startswith(': '):
            continue
        if re.match(r'^(- |\* )', b):
            for item in re.split(r'\n(?=- |\* )', b):
                para(re.sub(r'^(- |\* )', '', item).replace('\n', ' '), style='List Bullet')
            continue
        if re.match(r'^\d+\. ', b):
            for item in re.split(r'\n(?=\d+\. )', b):
                para(re.sub(r'^\d+\. ', '', item).replace('\n', ' '), style='List Number')
            continue
        para(b.replace('\n', ' '))
    path = out_dir / 'manuscript.docx'
    doc.save(path)
    return path


def tex_escape(s):
    """Escape LaTeX outside $…$ math."""
    parts = re.split(r'(\$\$[^$]+\$\$|\$[^$\n]+\$)', s)
    out = []
    for p in parts:
        if p.startswith('$'):
            out.append(p)
            continue
        p = re.sub(r'([&%#_{}])', r'\\\1', p)
        p = p.replace('°', r'$^\circ$').replace('²', r'$^2$').replace('³', r'$^3$').replace('⁻¹', r'$^{-1}$').replace('≥', r'$\geq$').replace('≤', r'$\leq$').replace('±', r'$\pm$')
        out.append(p)
    return ''.join(out)


def tex_inline(text):
    out = []
    for t, bold, italic, code in inline_runs(text):
        t = tex_escape(t)
        out.append(f"\\textbf{{{t}}}" if bold else f"\\textit{{{t}}}" if italic else f"\\texttt{{{t}}}" if code else t)
    return ''.join(out)


def tex_reference(B, k):
    """One APA reference in LaTeX: italics as \\textit, the DOI or URL unescaped in \\url."""
    out = []
    for t, it in B.reference(k):
        m = re.search(r'(https?://\S+)$', t)
        url = m.group(1) if m else ''
        body = t[:m.start()] if m else t
        if it:
            out.append(f"\\textit{{{tex_escape(body.strip())}}}" + (' ' if body.endswith(' ') else ''))
        else:
            out.append(tex_escape(body))
        if url:
            out.append(f"\\url{{{url}}}")
    return ''.join(out)


def render_tex(qmd, B, title, authors, out_dir):
    nums = crossref_numbers(qmd)
    cited = cited_in(qmd)
    L = [r'\documentclass[12pt]{article}', r'\usepackage[margin=1in]{geometry}', r'\usepackage{graphicx}', r'\usepackage{booktabs}',
         r'\usepackage{amsmath}', r'\usepackage[T1]{fontenc}', r'\usepackage[utf8]{inputenc}', r'\usepackage[hidelinks]{hyperref}',
         f"\\title{{{tex_escape(title)}}}", f"\\author{{{' \\and '.join(tex_escape(a) for a in (authors or ['Author Name']))}}}",
         r'\begin{document}', r'\maketitle']
    for b in md_blocks(qmd):
        b = b.strip()
        if b.startswith('::: {#refs}') or b == ':::':
            continue
        if b.startswith('#'):
            level = len(b) - len(b.lstrip('#'))
            h = re.sub(r'\s*\{[^}]*\}$', '', b.lstrip('#').strip())
            star = '*' if 'unnumbered' in b or h in ('Abstract', 'References') else ''
            L.append(f"\\{'sub' * max(level - 2, 0)}section{star}{{{tex_escape(h)}}}")
            if h == 'References':
                for k in B.ordered(cited):
                    L.append(r'\noindent\hangindent=0.5in\hangafter=1 ' + tex_reference(B, k) + r'\par')
            continue
        m = re.match(r'!\[(.*?)\]\((.*?)\)(\{#([\w-]+)\})?', b)
        if m:
            L += [r'\begin{figure}[ht]\centering', f"\\includegraphics[width=\\linewidth]{{{m.group(2)}}}",
                  f"\\caption{{{tex_inline(apa_text(m.group(1), B, nums))}}}", r'\end{figure}']
            continue
        if b.startswith('|'):
            lines = [l for l in b.splitlines() if l.startswith('|') and not re.match(r'^\|[\s:|-]+\|$', l)]
            cells = [[tex_inline(apa_text(c.strip(), B, nums)) for c in l.strip('|').split('|')] for l in lines]
            cap = next((l[2:] for l in b.splitlines() if l.startswith(': ')), '')
            L += [r'\begin{table}[ht]\centering', f"\\caption{{{tex_inline(apa_text(cap, B, nums))}}}", f"\\begin{{tabular}}{{{'l' + 'r' * (len(cells[0]) - 1)}}}", r'\toprule',
                  ' & '.join(cells[0]) + r' \\', r'\midrule'] + [' & '.join(r) + r' \\' for r in cells[1:]] + [r'\bottomrule', r'\end{tabular}', r'\end{table}']
            continue
        if b.startswith(': '):
            continue
        if re.match(r'^(- |\* )', b):
            items = re.split(r'\n(?=- |\* )', b)
            L.append('\\begin{itemize}\n' + '\n'.join('\\item ' + tex_inline(apa_text(re.sub(r'^(- |\* )', '', i).replace('\n', ' '), B, nums)) for i in items) + '\n\\end{itemize}')
            continue
        if re.match(r'^\d+\. ', b):
            items = re.split(r'\n(?=\d+\. )', b)
            L.append('\\begin{enumerate}\n' + '\n'.join('\\item ' + tex_inline(apa_text(re.sub(r'^\d+\. ', '', i).replace('\n', ' '), B, nums)) for i in items) + '\n\\end{enumerate}')
            continue
        L.append(tex_inline(apa_text(b.replace('\n', ' '), B, nums)))
    L += [r'\end{document}']
    path = out_dir / 'manuscript.tex'
    path.write_text('\n\n'.join(L) + '\n', encoding='utf-8')
    return path


def word_counts(qmd):
    """Words per slot (written text only) for the length check."""
    out = {}
    for name, body in existing_slots_text(qmd).items():
        if body.startswith('*['):
            out[name] = 0
            continue
        text = re.sub(r'!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?', ' ', body)          # figures
        text = '\n'.join(l for l in text.splitlines() if not l.startswith(('|', ': ')))  # tables and captions
        text = re.sub(r'\[[^\]]*@[^\]]*\]', ' ', text)
        out[name] = len(re.findall(r"[A-Za-z0-9][\w'’.-]*", text))
    return out


def existing_slots_text(text):
    return {m.group(1): m.group(2).strip() for m in re.finditer(r'<!-- SLOT:(\w+) -->\n(.*?)\n<!-- /SLOT:\1 -->', text, re.S)}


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
    try:
        target_words = int(float(os.environ.get('SKILL_PARAM_TARGET_WORDS', '10000') or 10000))
    except ValueError:
        target_words = 10000

    qmd, cited, figures, results, (facts_md, facts_json), B = build(project, out_dir, title, authors, journal, target_words)
    (out_dir / 'facts.md').write_text(facts_md, encoding='utf-8')
    (out_dir / 'facts.json').write_text(json.dumps(facts_json, indent=1, default=str), encoding='utf-8')
    used, missing = write_bib(B, cited, out_dir, qmd)
    (out_dir / 'manuscript.qmd').write_text(qmd, encoding='utf-8')
    shutil.copyfile(HERE / 'apa.csl', out_dir / 'apa.csl')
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
            notes.append('Quarto not installed: rendered .docx and .tex directly (APA 7 citations and references)')
            try:
                rendered.append(str(render_docx(qmd, B, title, authors, out_dir, project).relative_to(project)))
            except ImportError:
                notes.append('python-docx missing; .docx not written')
            rendered.append(str(render_tex(qmd, B, title, authors, out_dir).relative_to(project)))

    slots = existing_slots(out_dir / 'manuscript.qmd')
    todo = [k for k, v in slots.items() if v.startswith('*[')]
    for_agent = [k for k in todo if k in AGENT_SLOTS]
    words = word_counts(qmd)
    no_citation = sorted({d['label'] or d['source'] for d in facts_json['datasets'] if not d['references']})
    emit(type='complete', output_file=str((out_dir / 'manuscript.qmd').relative_to(project)),
         outputs=[str((out_dir / f).relative_to(project)) for f in ('manuscript.qmd', 'facts.md', 'facts.json', 'references.bib')] + rendered,
         result_sections=[h for _, h, _, _ in results], figures=[f for _, f, _ in figures], references=sorted(used),
         unresolved_citations=missing, datasets_without_citation=no_citation, slots_to_write=todo, agent_sections_to_draft=for_agent,
         author_sections_open=[k for k in todo if k not in AGENT_SLOTS], notes=notes,
         words={'total': sum(words.values()), 'target': target_words, 'by_section': words, 'targets': facts_json['length']},
         claim_result={'all_citations_resolved': not missing, 'has_results': bool(results), 'narrative_complete': not todo})


if __name__ == '__main__':
    main()
