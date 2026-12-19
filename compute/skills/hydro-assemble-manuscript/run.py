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
import hashlib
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

        def num(v):
            """A number, or None for an empty or missing value (a method that gives no confidence limits)."""
            try:
                return float(v) if v not in (None, '') else None
            except (TypeError, ValueError):
                return None
        q100 = next((x for x in rows if x.get('return_period_yr') in ('100', '100.0')), None)
        has_ci = any(num(x.get('ci_low_cfs')) is not None and num(x.get('ci_high_cfs')) is not None for x in rows)
        method = r.get('method') or (step['record'].get('params') or {}).get('method_id', '')
        years = r.get('n_years') or r.get('years')
        text = ''
        if q100 and num(q100.get('flow_cfs')) is not None:
            level = r.get('confidence_level') if isinstance(r.get('confidence_level'), (int, float)) else 0.9
            limits = (f" ({fmt(level * 100)}% limits {fmt(num(q100['ci_low_cfs']))}–{fmt(num(q100['ci_high_cfs']))} cfs)"
                      if num(q100.get('ci_low_cfs')) is not None and num(q100.get('ci_high_cfs')) is not None else '')
            text = (f"The fitted distribution{f' ({method})' if method else ''} gives a 100-year flood of "
                    f"{fmt(num(q100['flow_cfs']))} cfs{limits}{f' from {years} water years' if years else ''}.")
        table = None
        if rows:
            # Confidence-limit columns only when the method computed them.
            head = '| Return period (yr) | Discharge (cfs) |' + (' Lower limit (cfs) | Upper limit (cfs) |' if has_ci else '')
            table = [head, '|---:|---:|' + ('---:|---:|' if has_ci else '')]
            for x in rows:
                cells = [str(x.get('return_period_yr', '')), fmt(num(x.get('flow_cfs')))]
                if has_ci:
                    cells += [fmt(num(x.get('ci_low_cfs'))) if num(x.get('ci_low_cfs')) is not None else '—',
                              fmt(num(x.get('ci_high_cfs'))) if num(x.get('ci_high_cfs')) is not None else '—']
                table.append('| ' + ' | '.join(cells) + ' |')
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
    body = existing.get(name, SLOT_DEFAULTS.get(name) or f"*[{placeholder}]*")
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
    'highlights': "Highlights: three to five findings of 85 characters at most, each with its number (Elsevier journals)",
    'abstract': "Abstract: the author's, written last, 150 words at most",
    'keywords': "Keywords: five to ten terms separated by semicolons",
    'introduction': "Introduction: the author's (problem, what is known, gap, objectives, case studies)",
    'discussion': "Discussion: the author's (what the case studies show, comparison with prior studies, mechanisms, implications, Limitations)",
    'conclusions': "Conclusions: the author's (findings with their numbers, what they change, Future work)",
    'acknowledgments': "Acknowledgments: data providers by name and program, computing resources [AUTHORS TO CONFIRM]",
    'funding': "Funding: grant numbers, or that the research received no specific grant [AUTHORS TO CONFIRM]",
    'competing': "Declaration of competing interest [AUTHORS TO CONFIRM]",
    'credit': "CRediT authorship contribution statement: each author's roles [AUTHORS TO CONFIRM]",
}
# Back-matter slots that take a standard sentence until the author writes their own.
SLOT_DEFAULTS = {
    'competing': 'The authors declare that they have no known competing financial interests or personal relationships that could '
                 'have appeared to influence the work reported in this paper. [AUTHORS TO CONFIRM]',
}
AGENT_NAMES = {'claude': 'Claude (Anthropic)', 'codex': 'Codex (OpenAI)', 'gemini': 'Gemini (Google)'}


def genai_declaration(project):
    """The generative-AI declaration from what the study recorded: the agents and models in .hydroclaw/usage.jsonl."""
    used = {}
    path = project / '.hydroclaw' / 'usage.jsonl'
    for line in (path.read_text(encoding='utf-8').splitlines() if path.exists() else []):
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        # provider is "claude", "codex", "gemini", or "<api provider>:<model>" for HydroClaw's own agent loop
        provider, _, loop_model = str(e.get('provider') or '').partition(':')
        if not provider:
            continue
        name = AGENT_NAMES.get(provider, provider)
        model = str(e.get('model') or loop_model or '')
        used.setdefault(name, set())
        model = re.sub(r'^(agy|codex|claude)\s+', '', model.split('[')[0]).strip()
        if model and model.lower() not in ('default', 'auto'):
            used[name].add(model)
    tools = series([f"{n} ({', '.join(sorted(m))})" if m else n for n, m in sorted(used.items())]) if used else 'AI agents'
    return (f"During the preparation of this work the authors used HydroClaw [@HydroClaw], an agentic research environment, with {tools} "
            'to plan the analysis, retrieve data, write and run analysis scripts, and draft sections of the manuscript. After using these '
            'tools, the authors reviewed and edited the content as needed and take full responsibility for the content of the publication.')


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


def parse_md_table(md):
    """(header, rows) of the first markdown table in md, or None."""
    lines = [ln.strip() for ln in str(md or '').splitlines() if ln.strip().startswith('|')]
    if len(lines) < 3 or not re.fullmatch(r'\|[\s:\-|]+\|', lines[1]):
        return None
    cells = lambda ln: [c.strip() for c in ln.strip('|').split('|')]
    return cells(lines[0]), [cells(ln) for ln in lines[2:]]


def md_table_text(header, rows):
    num = lambda c: bool(re.fullmatch(r'[-−]?[\d,]+(\.\d+)?%?|—', c or ''))
    align = ['---:' if rows and all(num(r[i]) for r in rows if i < len(r)) else '---' for i in range(len(header))]
    return '\n'.join(['| ' + ' | '.join(header) + ' |', '|' + '|'.join(align) + '|'] + ['| ' + ' | '.join(r) + ' |' for r in rows])


def _num(c):
    try:
        return float(str(c).replace(',', '').replace('−', '-'))
    except ValueError:
        return None


def merge_fanout(facts_steps):
    """Steps fanned out over places (ids <step>__<place>) merged into one result per step: a sentence across the
    places, one table with a row per place (the members' tables pivoted when they share their first column, e.g.
    discharge by return period), and their complete tables stacked into one long table for the supplement."""
    groups, order = {}, []
    for x in facts_steps:
        sid = str(x['step'])
        key = (x['question'], sid.split('__')[0], x['capability']) if '__' in sid and not x['figure'] else None
        if key is None:
            order.append(x)
            continue
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(x)
    out = []
    for item in order:
        if not isinstance(item, tuple):
            out.append(item)
            continue
        members = groups[item]
        if len(members) == 1:
            out.append(members[0])
            continue
        question, group, cap = item
        ids = [str(m['step']).split('__', 1)[1] for m in members]
        place = 'Site' if all(re.fullmatch(r'\d{8,15}', i) for i in ids) else 'Place'
        parsed = [parse_md_table(m['tables'][0]['markdown']) if m['tables'] else None for m in members]
        main, supp, sentence, derived = [], [], '', []
        if all(parsed):
            heads = {tuple(p[0]) for p in parsed}
            keys = {tuple(r[0] for r in p[1]) for p in parsed}
            if len(heads) == 1:
                header = list(next(iter(heads)))
                # The complete tables, one row per place and key, for the supplement.
                supp.append({'caption': 'all places', 'markdown': md_table_text([place] + header, [[i] + r for i, p in zip(ids, parsed) for r in p[1]])})
                if len(keys) == 1 and len(header) >= 2:
                    # Keys as written for a reader: 100.0 → 100.
                    ks = [fmt(int(_num(k))) if _num(k) is not None and float(_num(k)).is_integer() else k for k in next(iter(keys))]
                    rows = [[i] + [r[1] for r in p[1]] for i, p in zip(ids, parsed)]
                    main.append({'caption': f"{header[1]} by {header[0][:1].lower() + header[0][1:]}, one row per {place.lower()}",
                                 'markdown': md_table_text([place] + ks, rows)})
                    # The sentence: the spread across places of the value at key 100 when present, else the middle key.
                    col = next((j for j, k in enumerate(ks) if _num(k) == 100), len(ks) // 2)
                    vals = sorted(v for v in (_num(r[col + 1]) for r in rows) if v is not None)
                    if vals:
                        med = vals[len(vals) // 2] if len(vals) % 2 else (vals[len(vals) // 2 - 1] + vals[len(vals) // 2]) / 2
                        derived.extend([vals[0], vals[-1], med, float(len(ids))])
                        name_unit = lambda h: (re.match(r'^(.*?)\s*\(([^)]+)\)\s*$', h) or re.match(r'^(.*)()$', h)).groups()
                        (vname, vunit), (kname, kunit) = name_unit(header[1]), name_unit(header[0])
                        u = f" {vunit}" if vunit else ''
                        sentence = (f"Across the {len(ids)} {place.lower()}s, the {vname.lower()} at a {kname.lower()} of {ks[col]}"
                                    f"{f' {kunit}' if kunit else ''} ranged from {fmt(vals[0])} to {fmt(vals[-1])}{u} (median {fmt(med)}{u}).")
        if not main:
            # Tables that do not line up: one long table (place column added) in the main text only when short.
            stacked = [[i] + r for i, p in zip(ids, parsed) if p for r in p[1]]
            header = [place] + (parsed[0][0] if parsed[0] else ['Result'])
            if stacked:
                (main if len(stacked) <= 40 else supp).append({'caption': 'all places', 'markdown': md_table_text(header, stacked)})
        if not sentence and (main or any(m['sentence'] for m in members)):
            sentence = f"Computed for {len(ids)} {place.lower()}s ({', '.join(ids[:4])}{', …' if len(ids) > 4 else ''}); the table gives each."
        first = members[0]
        out.append({**first, 'step': f"{group} ({len(ids)} {place.lower()}s)", 'sentence': sentence, 'tables': main,
                    'supplement_tables': supp, 'places': ids, 'record': [m['record'] for m in members],
                    'output_folder': [m['output_folder'] for m in members],
                    # the members' numbers plus the summary's (range, median, count), so the number check knows them
                    'numbers': [n for m in members for n in (m.get('numbers') or [])] + derived,
                    'place_sentences': {i: m['sentence'] for i, m in zip(ids, members) if m['sentence']}})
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

    # One step fanned out over places (ids <step>__<place>) is one result, not one per place.
    facts_steps = merge_fanout(facts_steps)
    results = [(x['question'], x['what'], x['sentence'], [(t['markdown'], t['caption']) for t in x['tables']])
               for x in facts_steps if (x['sentence'] or x['tables']) and not x['figure']]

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
    repro = reproduction_rows(project)
    supp = supplement_qmd(title, authors, datasets, steps, facts_steps, decisions, software, repro,
                          '\n'.join(existing_slots(out_dir / 'manuscript.qmd').values()), B)
    if supp[1]:
        F += ['## Supplementary material', '',
              'Reporting/paper/supplementary.qmd holds the complete records below. Cite them by number where the main text '
              'summarizes them ("Supplementary Table S2"), never by section, and do not repeat their contents in the text.', '']
        F += [f"- {label}: {cap}" for label, cap in supp[1]] + ['']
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
    # Front matter, the narrative sections, then the back matter in the Elsevier order (house blueprint).
    L = ['---', f'title: "{title}"', 'author:'] + [f'  - name: "{a}"' for a in (authors or ['[AUTHORS TO CONFIRM]'])]
    L += [f'date: "{date.today().isoformat()}"', 'bibliography: references.bib', 'csl: apa.csl', 'link-citations: true',
          'format:', '  docx:', '    reference-doc: reference.docx', '  pdf:', '    documentclass: article', '---', '',
          '## Highlights {.unnumbered}', '', slot('highlights', slots, AUTHOR_SLOTS['highlights']), '',
          '## Abstract {.unnumbered}', '', slot('abstract', slots, AUTHOR_SLOTS['abstract']), '',
          '## Keywords {.unnumbered}', '', slot('keywords', slots, AUTHOR_SLOTS['keywords']), '',
          '## Introduction', '', slot('introduction', slots, AUTHOR_SLOTS['introduction']), '',
          '## Study Area and Data', '', slot('data', slots, AGENT_SLOTS['data']), '',
          '## Methods', '', slot('methods', slots, AGENT_SLOTS['methods']), '',
          '## Results', '', slot('results', slots, AGENT_SLOTS['results']), '',
          '## Discussion', '', slot('discussion', slots, AUTHOR_SLOTS['discussion']), '',
          '## Conclusions', '', slot('conclusions', slots, AUTHOR_SLOTS['conclusions']), '',
          '## Data Availability', '', data_availability(datasets, B), '',
          '## Software and Code Availability', '', software_availability(software, runtimes, packages, commit), '',
          '## Acknowledgments', '', slot('acknowledgments', slots, AUTHOR_SLOTS['acknowledgments']), '',
          '## Funding', '', slot('funding', slots, AUTHOR_SLOTS['funding']), '',
          '## Declaration of Competing Interest', '', slot('competing', slots, AUTHOR_SLOTS['competing']), '',
          '## Declaration of Generative AI and AI-Assisted Technologies', '', genai_declaration(project), '',
          '## CRediT Authorship Contribution Statement', '', slot('credit', slots, AUTHOR_SLOTS['credit']), '',
          '## References', '', '::: {#refs}', ':::', '']
    return '\n'.join(L), cited, figures, results, (facts_md, facts_json), B, supp


SKIP_PARAMS = {'output_dir', 'script', 'inputs', 'project_path', 'node', 'node_options'}


def param_text(v):
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False, default=str)
    v = str(v).replace('|', '/').replace('\n', ' ')
    return v if len(v) <= 90 else v[:87] + '…'


def supplement_qmd(title, authors, datasets, steps, facts_steps, decisions, software, repro, slots_text, B):
    """The supplementary material, derived from the run records: complete records the main text summarizes and
    never a second description of the study (house rule). Tables and figures are numbered S1, S2, … in order."""
    L = ['---', f'title: "Supplementary Material for: {title}"', 'author:'] + [f'  - name: "{a}"' for a in (authors or ['[AUTHORS TO CONFIRM]'])]
    L += ['bibliography: references.bib', 'csl: apa.csl', 'format:', '  docx:', '    reference-doc: reference.docx', '---', '',
          '## Author notes {.unnumbered}', '',
          'This supplement was compiled from the study\'s run records and holds the complete records that the main text summarizes: '
          'every dataset request, the parameters of every analysis step, the analysis decisions, the full result tables, the '
          'software versions, and the figures the main text does not show. The main text cites its tables and figures by number '
          '(Supplementary Table S1). Check each caption, remove the records the paper does not need, and delete this note before '
          'submission.', '']
    n = 0
    sections = 0

    def sec(name):
        nonlocal sections
        sections += 1
        return f'## S{sections}. {name}'

    index = []  # (how the main text cites it, caption), for the facts sheet

    def table(head, rows, caption, aligns=None):
        nonlocal n
        n += 1
        index.append((f'Supplementary Table S{n}', caption))
        al = aligns or ['---'] * len(head)
        return ['| ' + ' | '.join(head) + ' |', '|' + '|'.join(al) + '|'] + ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows] \
            + ['', f": {caption} {{#tbl-s{n}}}", '']

    if datasets:
        L += [sec('Data records'), '',
              'Each dataset the analysis used is listed with the request sent to its provider, the period covered, the date of '
              'retrieval and the number of records received, so that every input can be requested again.', '']
        L += table(['Dataset', 'Provider', 'Request', 'Period', 'Retrieved', 'Records', 'Citation'],
                   [[d['label'] or d['source'], d['provider'] or '—', param_text(request_text(d['request'])), period_text(d['period']),
                     (d['retrieved'] or '')[:10], d['records'] if d['records'] is not None else '—',
                     '; '.join(f"[@{k}]" for k in d['references']) or '—'] for d in datasets],
                   'Datasets retrieved for the study, with their requests, periods, retrieval dates and record counts.',
                   ['---', '---', '------', '---', '---', '--:', '---'])
    rows = []
    for s in steps:
        params = (s['record'].get('params') or {})
        shown = '; '.join(f"{k} = {param_text(v)}" for k, v in params.items() if k not in SKIP_PARAMS and v not in (None, '', [], {}))
        if shown:
            rows.append([s['question'].upper(), str(s['step']), prose(s['purpose']) or s['capability'] or '', shown])
    if rows:
        L += [sec('Analysis settings'), '',
              'The settings of every analysis step are listed in the order the analysis ran, so that each result can be reproduced '
              'with the values that produced it.', '']
        L += table(['Question', 'Step', 'Purpose', 'Settings'], rows, 'Settings of each analysis step.', ['---', '---', '----', '--------'])
    if decisions:
        L += [sec('Analysis decisions'), '',
              'The choices made while the analysis was planned and run are listed with their reasons and the question they apply to.', '']
        L += table(['Question', 'Decision', 'Reason'], [[(d.get('question') or 'all').upper(), param_text(d.get('what') or ''), param_text(d.get('why') or '—')]
                                                     for d in decisions], 'Analysis decisions and their reasons.', ['---', '------', '------'])
    # A step fanned out over places gives its complete long table here (supplement_tables), not one table per place.
    full = [x for x in facts_steps if x.get('supplement_tables') or x['tables']]
    if full:
        L += [sec('Result records'), '',
              'The complete result tables of each analysis step are given here; the main text reports their key values.', '']
        for x in full:
            for t in (x.get('supplement_tables') or x['tables']):
                n += 1
                what = x['what'][:1].upper() + x['what'][1:]
                detail = f", {t['caption']}" if t['caption'] else ''
                index.append((f'Supplementary Table S{n}', f"{what} ({x['question'].upper()}){detail}"))
                L += [t['markdown'], '', f": {what} ({x['question'].upper()}){detail}. {{#tbl-s{n}}}", '']
    if repro:
        L += [sec('Reproduction of published values'), '',
              'Methods implemented for the study were checked against values published for the same data, with the tolerance below.', '']
        L += table(['Quantity', 'Published', 'Reproduced', 'Tolerance', 'Match'],
                   [[r['label'], fmt(r['expected']), fmt(r['got']), fmt(r['tolerance']), 'yes' if r['pass'] else 'no'] for r in repro],
                   'Reproduction of published values.', ['---', '--:', '--:', '--:', '---'])
    if software:
        L += [sec('Software'), '',
              'The runtimes and packages the analysis ran with are listed with the versions recorded at run time.', '']
        L += table(['Software', 'Version', 'Citation'], [[e['title'].split(':')[0], e.get('version') or '—', f"[@{k}]"] for k, e in software.items()],
                   'Software and versions recorded with the results.', ['---', '---', '---'])
    shown_paths = set(re.findall(r'!\[[^\]]*\]\(([^)]+)\)', slots_text))
    extra = [x['figure'] for x in facts_steps if x['figure'] and x['figure']['path'] not in shown_paths]
    if extra:
        L += [sec('Additional figures'), '', 'Figures produced by the analysis that the main text does not show are given here.', '']
        for k, f in enumerate(extra, 1):
            index.append((f'Supplementary Figure S{k}', f"{f['what']} ({f['question'].upper()})"))
            L += [f"![{f['what'][:1].upper() + f['what'][1:]} ({f['question'].upper()}). [AUTHORS TO CONFIRM caption]]({f['path']}){{#fig-s{k}}}", '']
    L += ['## References', '', '::: {#refs}', ':::', '']
    return '\n'.join(L), index


LENGTH_SHARE = [('abstract', 'Abstract', 0.025), ('introduction', 'Introduction', 0.14), ('data', 'Study area and data', 0.11),
                ('methods', 'Methods', 0.25), ('results', 'Results', 0.24), ('discussion', 'Discussion', 0.195), ('conclusions', 'Conclusions', 0.04)]


def length_budget(total):
    """Words per section for a main text of about `total` words; the abstract is 150 words at most (house rule A)."""
    out = []
    for sid, label, share in LENGTH_SHARE:
        n = int(round(total * share / 50.0) * 50)
        if sid == 'abstract':
            n = 150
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
    """Figure, table and equation numbers by order of appearance ({#fig-…}, {#tbl-…}, {#eq-…})."""
    nums, count = {}, {'fig': 0, 'tbl': 0, 'eq': 0}
    for m in re.finditer(r'\{#((fig|tbl|eq)-[\w-]+)\}', qmd):
        if m.group(1) not in nums:
            count[m.group(2)] += 1
            nums[m.group(1)] = count[m.group(2)]
    return nums


def apa_text(text, B, nums):
    """Pandoc citations and cross-references to APA 7 text: [@a; @b] -> (A, 2001; B & C, 1998); @a -> A (2001); @fig-x -> Figure 1."""
    def xref(ref):
        kind = 'Figure' if ref.startswith('fig-') else 'Eq.' if ref.startswith('eq-') else 'Table'
        return f"{kind} {nums.get(ref, '?')}"

    def group(m):
        inner = m.group(1)
        if not re.search(r'@[\w-]', inner):
            return m.group(0)
        parts = [p.strip() for p in inner.split(';')]
        refs = [re.match(r'^-?@((?:fig|tbl|eq)-[\w-]+)$', p) for p in parts]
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
    text = re.sub(r'(?<![\w.])@((?:fig|tbl|eq)-[\w-]+)', lambda m: xref(m.group(1)), text)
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


def render_docx(qmd, B, title, authors, out_dir, project, name='manuscript.docx', prefix=''):
    """The manuscript (or supplement) as a Word file in the lab's house style (house_docx.py): reference.docx
    styles, booktabs tables with the caption above, figure captions below, numbered equations, APA 7 citations."""
    from house_docx import HouseDoc
    doc = HouseDoc()
    doc.title(title)
    doc.authors(authors)
    nums = {k: f'{prefix}{v}' for k, v in crossref_numbers(qmd).items()}
    cited = cited_in(qmd)
    text = lambda t: apa_text(t, B, nums)
    blocks = [b.strip() for b in md_blocks(qmd)]
    i = 0
    while i < len(blocks):
        b = blocks[i]
        i += 1
        if b.startswith('::: {#refs}') or b == ':::' or b.startswith('<!--'):
            continue
        if b.startswith('#'):
            level = len(b) - len(b.lstrip('#'))
            heading = re.sub(r'\s*\{[^}]*\}$', '', b.lstrip('#').strip())
            if '{.unnumbered}' in b and heading in ('Abstract', 'Keywords', 'Highlights'):
                doc.label(heading)
            else:
                doc.heading(heading, level - 1)
            if heading == 'References':
                for k in B.ordered(cited):
                    doc.reference(B.reference(k))
            continue
        m = re.match(r'!\[(.*?)\]\((.*?)\)(\{#([\w-]+)[^}]*\})?', b, re.S)
        if m:
            doc.figure((out_dir / m.group(2)).resolve(), m.group(1).replace('\n', ' '), nums.get(m.group(4) or ''), text)
            continue
        if b.startswith('|'):
            lines = b.splitlines()
            cap = next((l[2:] for l in lines if l.startswith(': ')), None)
            if cap is None and i < len(blocks) and blocks[i].startswith(': '):
                cap = blocks[i][2:]
                i += 1
            sep = next((l for l in lines if re.match(r'^\|[\s:|-]+\|$', l)), '')
            aligns = ['center' if c.strip().startswith(':') and c.strip().endswith(':') else 'right' if c.strip().endswith(':') else None
                      for c in sep.strip('|').split('|')] if sep else None
            rows = [[c.strip() for c in l.strip('|').split('|')] for l in lines if l.startswith('|') and l != sep]
            tid = re.search(r'\{#(tbl-[\w-]+)\}', cap or '')
            cap = re.sub(r'\s*\{#[^}]*\}\s*$', '', cap or '').strip() or None
            doc.table(rows, cap, nums.get(tid.group(1)) if tid else None, aligns, text)
            continue
        if b.startswith(': '):
            continue
        if b.startswith('$$'):
            mm = re.match(r'\$\$(.*?)\$\$\s*(\{#(eq-[\w-]+)\})?', b, re.S)
            if mm:
                doc.equation(mm.group(1).replace('\n', ' '), nums.get(mm.group(3) or ''))
                continue
        if re.match(r'^(- |\* )', b):
            doc.bullets([re.sub(r'^(- |\* )', '', item).replace('\n', ' ') for item in re.split(r'\n(?=- |\* )', b)], text)
            continue
        if re.match(r'^\d+\. ', b):
            doc.bullets([re.sub(r'^\d+\. ', '', item).replace('\n', ' ') for item in re.split(r'\n(?=\d+\. )', b)], text)
            continue
        doc.paragraph(b.replace('\n', ' '), text)
    return doc.save(out_dir / name)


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


# Keys of facts.json that change with a run, an assembly, the title or the length targets without changing what the
# results say (a new title must not send every section back for rewriting).
VOLATILE_FACTS = {'assembledAt', 'createdAt', 'record', 'stamp', 'output_folder', 'title', 'targetWords', 'length'}
ISO_TIME = re.compile(r'\d{4}-\d\d-\d\dT[\d:.\-]+Z?')


def facts_stamp(facts):
    """A fingerprint of what the facts say (numbers, sentences, tables, readiness), not of when they were recorded.
    A section written against one stamp is stale once the facts carry another (server/utils/manuscript.js)."""
    def norm(v):
        if isinstance(v, dict):
            return {k: norm(x) for k, x in v.items() if k not in VOLATILE_FACTS}
        if isinstance(v, list):
            return [norm(x) for x in v]
        return ISO_TIME.sub('', v) if isinstance(v, str) else v
    text = json.dumps(norm(facts or {}), sort_keys=True, default=str)
    return hashlib.sha256(text.encode('utf-8')).hexdigest()[:16]


def stamp_sections(out_dir, qmd, old_facts, new_stamp):
    """Record, for each written slot, the facts it was written against (Reporting/paper/written.json; write_section
    stamps a slot with the facts current when it is saved). A slot carried over without a stamp was written before
    this assembly, so against the previous facts. Returns the slots written against facts that have since changed."""
    path = out_dir / 'written.json'
    written = load_json(path, {}) or {}
    marks = written.get('sections') or {}
    old_stamp = facts_stamp(old_facts) if old_facts else None
    for name, body in existing_slots_text(qmd).items():
        if not body or body.startswith('*['):
            marks.pop(name, None)
        elif name not in marks:
            marks[name] = old_stamp or new_stamp
    path.write_text(json.dumps({'sections': marks}, indent=1) + '\n', encoding='utf-8')
    return sorted(n for n, s in marks.items() if s != new_stamp)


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

    qmd, cited, figures, results, (facts_md, facts_json), B, (supp_qmd, _) = build(project, out_dir, title, authors, journal, target_words)
    # What the analysis supports (server/utils/readiness.js writes .hydroclaw/readiness.json): a study that is
    # not ready for a manuscript is assembled as a labelled technical report or partial results, its gaps stated
    # at the top of the document and of the facts the sections are drafted from.
    readiness = load_json(project / '.hydroclaw' / 'readiness.json', None) or {}
    level = readiness.get('level') or 'manuscript'
    doc_type = {'report': 'Technical report', 'partial': 'Partial results'}.get(level, 'Manuscript')
    gaps = [g for q in readiness.get('questions', []) for g in q.get('gaps', [])]
    if level != 'manuscript':
        lines = [f"**Status: {doc_type.lower()}.** {readiness.get('summary', '')} The text must not claim more than the analysis supports:", '']
        lines += [f"- {g.get('what', '')}" for g in gaps[:20]] + ['']
        block = '\n'.join(lines)
        if qmd.startswith('---'):
            end = qmd.find('\n---', 3)
            end = qmd.find('\n', end + 4) if end >= 0 else -1
            qmd = (qmd[:end + 1] + '\n' + block + '\n' + qmd[end + 1:]) if end >= 0 else block + '\n' + qmd
        else:
            qmd = block + '\n' + qmd
        facts_md = '## Readiness\n\n' + block + '\n' + facts_md
        facts_json['readiness'] = {'level': level, 'document_type': doc_type, 'gaps': gaps}
    old_facts = load_json(out_dir / 'facts.json', None)
    facts_json['stamp'] = facts_stamp(facts_json)
    stale = stamp_sections(out_dir, qmd, old_facts, facts_json['stamp'])
    (out_dir / 'facts.md').write_text(facts_md, encoding='utf-8')
    (out_dir / 'facts.json').write_text(json.dumps(facts_json, indent=1, default=str), encoding='utf-8')
    used, missing = write_bib(B, cited | cited_in(supp_qmd), out_dir, qmd + '\n' + supp_qmd)
    (out_dir / 'manuscript.qmd').write_text(qmd, encoding='utf-8')
    (out_dir / 'supplementary.qmd').write_text(supp_qmd, encoding='utf-8')
    shutil.copyfile(HERE / 'apa.csl', out_dir / 'apa.csl')
    if (HERE / 'reference.docx').exists():  # house Word styles (Quarto's reference-doc and the direct renderer)
        shutil.copyfile(HERE / 'reference.docx', out_dir / 'reference.docx')
    fmt_note = {'agu': '# AGU: quarto add quarto-journals/agu, then use format: agu-pdf',
                'copernicus': '# Copernicus (HESS/NHESS): quarto add quarto-journals/copernicus, then use format: copernicus-pdf'}.get(journal, '')
    (out_dir / '_quarto.yml').write_text(f"project:\n  type: default\n{fmt_note}\n", encoding='utf-8')
    emit(type='progress', message=f"facts.md: {len(results)} results, {len(figures)} figures, {len(used)} references; manuscript.qmd laid out")

    rendered, notes = [], []
    if render:
        quarto = shutil.which('quarto')
        if quarto:
            for doc_name in ('manuscript', 'supplementary'):
                for f in ('docx', 'pdf'):
                    p = subprocess.run([quarto, 'render', f'{doc_name}.qmd', '--to', f], cwd=out_dir, capture_output=True, text=True)
                    (rendered if p.returncode == 0 else notes).append(f"{doc_name}.{f}" if p.returncode == 0 else f"quarto {doc_name} {f}: {p.stderr.strip()[-300:]}")
        else:
            notes.append('Quarto not installed: rendered .docx and .tex directly (APA 7 citations and references)')
            try:
                rendered.append(str(render_docx(qmd, B, title, authors, out_dir, project).relative_to(project)))
                rendered.append(str(render_docx(supp_qmd, B, f'Supplementary Material for: {title}', authors, out_dir, project,
                                                name='supplementary.docx', prefix='S').relative_to(project)))
            except ImportError:
                notes.append('python-docx missing; .docx not written')
            rendered.append(str(render_tex(qmd, B, title, authors, out_dir).relative_to(project)))

    slots = existing_slots(out_dir / 'manuscript.qmd')
    todo = [k for k, v in slots.items() if v.startswith('*[')]
    for_agent = [k for k in todo if k in AGENT_SLOTS]
    words = word_counts(qmd)
    no_citation = sorted({d['label'] or d['source'] for d in facts_json['datasets'] if not d['references']})
    emit(type='complete', output_file=str((out_dir / 'manuscript.qmd').relative_to(project)),
         outputs=[str((out_dir / f).relative_to(project)) for f in ('manuscript.qmd', 'supplementary.qmd', 'facts.md', 'facts.json', 'references.bib')] + rendered,
         result_sections=[h for _, h, _, _ in results], figures=[f for _, f, _ in figures], references=sorted(used),
         unresolved_citations=missing, datasets_without_citation=no_citation, slots_to_write=todo, agent_sections_to_draft=for_agent,
         author_sections_open=[k for k in todo if k not in AGENT_SLOTS], notes=notes,
         words={'total': sum(words.values()), 'target': target_words, 'by_section': words, 'targets': facts_json['length']},
         document_type=doc_type, readiness=level, readiness_gaps=[g.get('what') for g in gaps][:10],
         **({'note': f"Assembled as {doc_type.lower()}, not a manuscript: close the gaps check_readiness lists, then assemble again."} if level != 'manuscript' else {}),
         # Written sections whose facts changed since they were written: each may now say something the records
         # no longer support (a check "not yet run", a number that moved). Re-read and update or confirm each one.
         **({'stale_sections': stale, 'stale_note': f"Written against earlier facts: {', '.join(stale)}. Read each against facts.md and update it "
             "(write_section); re-save it unchanged if it still holds. The author's sections need the author's go before you rewrite them."} if stale else {}),
         **({'title_note': 'The study has no title: assemble again with title set (a short, specific title the author confirms).'}
            if title == 'Untitled study' else {}),
         claim_result={'all_citations_resolved': not missing, 'has_results': bool(results), 'narrative_complete': not todo,
                       'manuscript_ready': level == 'manuscript'})


if __name__ == '__main__':
    main()
