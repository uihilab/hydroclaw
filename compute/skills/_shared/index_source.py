#!/usr/bin/env python3
"""
compute/skills/_shared/index_source.py <source_dir> <out_json>

Static index of a code source for method curation: one card per public
function (and public class method) with its signature, typed parameters,
documented parameters and return value, references cited in its docstring
(DOIs, author-year), whether the source's tests call it, and its line; per
module the third-party imports; per source the declared requirements and the
DOIs in its README or CITATION.cff. Python files and notebook code cells are
parsed with the ast module (no code is executed); R and JavaScript functions
are found with simple patterns. HydroClaw ranks these cards against the
method graph (server/utils/curation.js), so an agent reviews a few candidates
instead of reading the source.
"""
import ast
import json
import re
import sys
from pathlib import Path

SKIP_DIRS = {'.git', '.venv', 'venv', 'env', 'node_modules', '__pycache__', 'build', 'dist', '.ipynb_checkpoints',
             'site-packages', '.mypy_cache', '.pytest_cache', 'tests', 'test', 'docs', 'examples', '.hydroclaw-nb'}
MAX_FILE_BYTES = 1_500_000
TEST_DIRS = {'tests', 'test'}
DOI = re.compile(r'\b(10\.\d{4,9}/[^\s;,)\]>"\']*[^\s;,.)\]>"\'])')
AUTHOR_YEAR = re.compile(r"\b([A-Z][A-Za-z'\-]+)(?:,\s*(?:[A-Z]\.\s*)+)?(?:\s+et\s+al\.?|,?\s+(?:and|&)\s+[A-Z][A-Za-z'\-]+(?:,\s*(?:[A-Z]\.\s*)+)?)?,?\s+\(?((?:19|20)\d{2})[a-z]?\)?")
SECTION = re.compile(r'^\s*(Parameters|Arguments|Args|Returns|Return|Yields|References|Notes|Examples|Raises|See Also)\s*:?\s*$')
NOT_AUTHORS = {'In', 'The', 'See', 'Version', 'Since', 'Updated', 'Added', 'Changed', 'January', 'February', 'March', 'April',
               'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'}


def first_line(doc):
    if not doc:
        return None
    line = doc.strip().splitlines()[0].strip()
    return line[:200]


def annotation(node):
    try:
        return ast.unparse(node) if node is not None else None
    except Exception:
        return None


def refs_in(text):
    """DOIs and author-year citations in a docstring or README."""
    if not text:
        return []
    found = [d.lower() for d in DOI.findall(text)]
    found += [f'{a} {y}' for a, y in AUTHOR_YEAR.findall(text) if a not in NOT_AUTHORS]
    return sorted(set(found))[:12]


def doc_sections(doc):
    """Parameter and return descriptions from numpydoc or Google-style docstrings."""
    params, returns, current, name = {}, [], None, None
    for line in (doc or '').splitlines():
        m = SECTION.match(line)
        if m:
            head = m.group(1).lower()
            current = 'params' if head in ('parameters', 'arguments', 'args') else 'returns' if head.startswith(('return', 'yield')) else None
            name = None
            continue
        if re.match(r'^\s*-{3,}\s*$', line):
            continue
        if current == 'params':
            pm = re.match(r'^\s{0,8}([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:\s*(.*)$', line)
            if pm:
                name = pm.group(1)
                params[name] = ' '.join(x for x in (pm.group(2), pm.group(3)) if x).strip()[:200]
            elif name and line.strip():
                params[name] = (params[name] + ' ' + line.strip())[:240]
        elif current == 'returns' and line.strip():
            returns.append(line.strip())
    return params, ' '.join(returns)[:240]


def card(fn, name, tested):
    """One method card: what retrieval and adapter generation need."""
    doc = ast.get_docstring(fn) or ''
    params_doc, returns_doc = doc_sections(doc)
    a = fn.args
    defaults = [None] * (len(a.args) - len(a.defaults)) + list(a.defaults)
    params = []
    for arg, d in list(zip(a.args, defaults)) + list(zip(a.kwonlyargs, a.kw_defaults)):
        if arg.arg in ('self', 'cls'):
            continue
        p = {'name': arg.arg}
        if arg.annotation is not None:
            p['ann'] = annotation(arg.annotation)
        if d is not None:
            try:
                p['default'] = ast.unparse(d)[:40]
            except Exception:
                p['default'] = '...'
        params.append(p)
    c = {'name': name, 'sig': signature(fn), 'doc': first_line(doc), 'line': fn.lineno, 'params': params}
    body = ' '.join(doc.split())
    if body and len(body) > len(c['doc'] or ''):
        c['summary'] = body[:400]
    if params_doc:
        c['params_doc'] = params_doc
    if returns_doc:
        c['returns_doc'] = returns_doc
    refs = refs_in(doc)
    if refs:
        c['refs'] = refs
    if name.split('.')[-1] in tested:
        c['tested'] = True
    return c


def signature(fn):
    a = fn.args
    params = []
    defaults = [None] * (len(a.args) - len(a.defaults)) + list(a.defaults)
    for arg, d in zip(a.args, defaults):
        p = arg.arg
        if arg.annotation is not None:
            p += f': {annotation(arg.annotation)}'
        if d is not None:
            try:
                p += f' = {ast.unparse(d)[:40]}'
            except Exception:
                p += ' = ...'
        params.append(p)
    if a.vararg:
        params.append('*' + a.vararg.arg)
    for arg, d in zip(a.kwonlyargs, a.kw_defaults):
        p = arg.arg + (f' = {ast.unparse(d)[:40]}' if d is not None else '')
        params.append(p)
    if a.kwarg:
        params.append('**' + a.kwarg.arg)
    ret = annotation(fn.returns)
    return f"({', '.join(params)})" + (f' -> {ret}' if ret else '')


def notebook_code(path):
    """Code cells of a Jupyter notebook, with magics and shell lines dropped."""
    nb = json.loads(path.read_text(encoding='utf-8-sig', errors='replace'))
    lines = []
    for c in nb.get('cells', []):
        if c.get('cell_type') != 'code':
            continue
        src = c.get('source', '')
        src = ''.join(src) if isinstance(src, list) else src
        lines += [l for l in src.splitlines() if not l.lstrip().startswith(('%', '!'))]
        lines.append('')
    return '\n'.join(lines)


def index_python(path, rel, tested=frozenset(), text=None):
    try:
        tree = ast.parse(text if text is not None else path.read_text(encoding='utf-8-sig', errors='replace'))
    except SyntaxError as e:
        return {'module': rel, 'error': f'syntax error line {e.lineno}'}
    mdoc = ast.get_docstring(tree)
    mod = {'module': rel, 'doc': first_line(mdoc), 'functions': [], 'imports': set()}
    if refs_in(mdoc):
        mod['refs'] = refs_in(mdoc)
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and not node.name.startswith('_'):
            mod['functions'].append(card(node, node.name, tested))
        elif isinstance(node, ast.ClassDef) and not node.name.startswith('_'):
            for sub in node.body:
                if isinstance(sub, (ast.FunctionDef, ast.AsyncFunctionDef)) and not sub.name.startswith('_'):
                    mod['functions'].append(card(sub, f'{node.name}.{sub.name}', tested))
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            mod['imports'].update(a.name.split('.')[0] for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            mod['imports'].add(node.module.split('.')[0])
    mod['imports'] = sorted(mod['imports'])
    return mod


R_FN = re.compile(r'^\s*([A-Za-z.][A-Za-z0-9._]*)\s*(?:<-|=)\s*function\s*\(([^)]*)\)', re.M)
JS_FN = re.compile(r'^\s*export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)|^\s*export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>', re.M)


def index_regex(path, rel, lang):
    text = path.read_text(encoding='utf-8-sig', errors='replace')
    fns = []
    if lang == 'r':
        for m in R_FN.finditer(text):
            line = text.count('\n', 0, m.start()) + 1
            prev = text[:m.start()].rstrip().splitlines()[-1:] if m.start() else []
            doc = prev[0].lstrip("#' ").strip()[:200] if prev and prev[0].lstrip().startswith('#') else None
            fns.append({'name': m.group(1), 'sig': f'({m.group(2).strip()})', 'doc': doc, 'line': line})
    else:
        for m in JS_FN.finditer(text):
            name = m.group(1) or m.group(3)
            args = m.group(2) if m.group(1) else m.group(4)
            fns.append({'name': name, 'sig': f'({(args or "").strip()})', 'doc': None, 'line': text.count('\n', 0, m.start()) + 1})
    return {'module': rel, 'lang': lang, 'functions': fns}


def requirements(root):
    reqs = {}
    for name in ('requirements.txt', 'requirements-dev.txt', 'environment.yml', 'pyproject.toml', 'DESCRIPTION', 'package.json'):
        p = root / name
        if p.is_file():
            reqs[name] = p.read_text(encoding='utf-8-sig', errors='replace')[:4000]
    return reqs


def tested_names(root):
    """Names called or imported in the source's test files."""
    names = set()
    for p in root.rglob('*.py'):
        parts = p.relative_to(root).parts
        if not (TEST_DIRS & set(parts[:-1]) or p.name.startswith('test_') or p.name.endswith('_test.py')):
            continue
        try:
            tree = ast.parse(p.read_text(encoding='utf-8-sig', errors='replace'))
        except (SyntaxError, ValueError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                f = node.func
                names.add(f.attr if isinstance(f, ast.Attribute) else getattr(f, 'id', ''))
            elif isinstance(node, ast.ImportFrom):
                names.update(a.name for a in node.names)
    names.discard('')
    return frozenset(names)


def main():
    root = Path(sys.argv[1]).resolve()
    out = Path(sys.argv[2])
    tested = tested_names(root)
    modules = []
    for p in sorted(root.rglob('*')):
        if not p.is_file() or any(part in SKIP_DIRS for part in p.relative_to(root).parts[:-1]):
            continue
        if p.stat().st_size > MAX_FILE_BYTES:
            continue
        rel = p.relative_to(root).as_posix()
        ext = p.suffix.lower()
        if ext == '.py':
            modules.append(index_python(p, rel, tested))
        elif ext == '.ipynb':
            try:
                modules.append({**index_python(p, rel, tested, notebook_code(p)), 'notebook': True})
            except (ValueError, KeyError):
                continue
        elif ext == '.r':
            modules.append(index_regex(p, rel, 'r'))
        elif ext in ('.js', '.mjs', '.ts'):
            modules.append(index_regex(p, rel, 'js'))
    # Third-party imports per module: not stdlib, not a module of this repository.
    local = {Path(m['module']).stem for m in modules} | {p.name for p in root.iterdir() if p.is_dir()}
    stdlib = set(getattr(sys, 'stdlib_module_names', ()))
    for m in modules:
        if 'imports' in m:
            m['third_party'] = sorted(i for i in m['imports'] if i not in stdlib and i not in local)
    modules = [m for m in modules if m.get('functions') or m.get('error')]
    readme = next((root / n for n in ('README.md', 'README.rst', 'README.txt', 'README') if (root / n).is_file()), None)
    readme_text = readme.read_text(encoding='utf-8-sig', errors='replace') if readme else ''
    cff = root / 'CITATION.cff'
    cff_text = cff.read_text(encoding='utf-8-sig', errors='replace') if cff.is_file() else ''
    index = {
        'root': str(root),
        'readme': readme_text[:3000] or None,
        'dois': sorted({d.lower() for d in DOI.findall(readme_text + '\n' + cff_text)})[:20],
        'has_tests': len(tested) > 0,
        'requirements': requirements(root),
        'modules': modules,
        'counts': {'modules': len(modules), 'functions': sum(len(m.get('functions', [])) for m in modules)},
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(index, indent=1), encoding='utf-8')
    print(json.dumps({'type': 'complete', 'counts': index['counts']}))


if __name__ == '__main__':
    main()
