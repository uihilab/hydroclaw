#!/usr/bin/env python3
"""
compute/skills/_shared/index_source.py <source_dir> <out_json>

Static index of a code repository for skill induction: modules, top-level
functions (and public class methods) with signatures, first docstring line
and line number; imports; declared requirements. Python is parsed with the
ast module (no code is executed); R and JavaScript functions are found with
simple patterns. The index lets an agent map functions to capabilities by
reading a few thousand tokens instead of the whole repository.
"""
import ast
import json
import re
import sys
from pathlib import Path

SKIP_DIRS = {'.git', '.venv', 'venv', 'env', 'node_modules', '__pycache__', 'build', 'dist', '.ipynb_checkpoints',
             'site-packages', '.mypy_cache', '.pytest_cache', 'tests', 'test', 'docs', 'examples'}
MAX_FILE_BYTES = 1_500_000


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


def index_python(path, rel):
    try:
        tree = ast.parse(path.read_text(encoding='utf-8', errors='replace'))
    except SyntaxError as e:
        return {'module': rel, 'error': f'syntax error line {e.lineno}'}
    mod = {'module': rel, 'doc': first_line(ast.get_docstring(tree)), 'functions': [], 'imports': set()}
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and not node.name.startswith('_'):
            mod['functions'].append({'name': node.name, 'sig': signature(node), 'doc': first_line(ast.get_docstring(node)), 'line': node.lineno})
        elif isinstance(node, ast.ClassDef) and not node.name.startswith('_'):
            for sub in node.body:
                if isinstance(sub, (ast.FunctionDef, ast.AsyncFunctionDef)) and not sub.name.startswith('_'):
                    mod['functions'].append({'name': f'{node.name}.{sub.name}', 'sig': signature(sub), 'doc': first_line(ast.get_docstring(sub)), 'line': sub.lineno})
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
    text = path.read_text(encoding='utf-8', errors='replace')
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
            reqs[name] = p.read_text(encoding='utf-8', errors='replace')[:4000]
    return reqs


def main():
    root = Path(sys.argv[1]).resolve()
    out = Path(sys.argv[2])
    modules = []
    for p in sorted(root.rglob('*')):
        if not p.is_file() or any(part in SKIP_DIRS for part in p.relative_to(root).parts[:-1]):
            continue
        if p.stat().st_size > MAX_FILE_BYTES:
            continue
        rel = p.relative_to(root).as_posix()
        ext = p.suffix.lower()
        if ext == '.py':
            modules.append(index_python(p, rel))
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
    index = {
        'root': str(root),
        'readme': readme.read_text(encoding='utf-8', errors='replace')[:3000] if readme else None,
        'requirements': requirements(root),
        'modules': modules,
        'counts': {'modules': len(modules), 'functions': sum(len(m.get('functions', [])) for m in modules)},
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(index, indent=1), encoding='utf-8')
    print(json.dumps({'type': 'complete', 'counts': index['counts']}))


if __name__ == '__main__':
    main()
