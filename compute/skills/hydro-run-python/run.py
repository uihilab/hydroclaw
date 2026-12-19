#!/usr/bin/env python3
"""
hydro-run-python/run.py
Runs an agent-written method script that calls an established package
(see compute/methods/catalog.json) inside HydroClaw's private Python env.

The script is saved to .hydroclaw/scripts/ before it runs, so the exact code
behind every result stays with the project; the executor's provenance
record links to it. The script gets inputs(), out(), emit(), complete(),
fail() and run_container() from _shared/hydroclaw.py, pre-imported.

Params:
  script       Python source (or script_file: a path in the project)
  name         short run name, used for file names (default: method)
  inputs       JSON object passed to the script via inputs()
  packages     pip install names the script needs (installed on first use)
  method_id    catalog id the script implements (recorded, optional)
  output_dir   default Analysis/outputs/<name>
"""
import hashlib
import importlib.metadata as md
import json
import os
import re
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
import hydroclaw  # noqa: E402

name = re.sub(r'[^A-Za-z0-9_-]+', '_', os.environ.get('SKILL_PARAM_NAME', '') or 'method')[:60]
script = os.environ.get('SKILL_PARAM_SCRIPT', '')
script_file = os.environ.get('SKILL_PARAM_SCRIPT_FILE', '')
if not script and script_file:
    try:
        script = Path(script_file).read_text(encoding='utf-8')
    except OSError as e:
        hydroclaw.fail(f"Cannot read script_file: {e}")
if not script.strip():
    hydroclaw.fail("Parameter 'script' (or 'script_file') is required")

packages = json.loads(os.environ.get('SKILL_PARAM_PACKAGES', '[]') or '[]')
os.environ['HYDROCLAW_INPUTS'] = os.environ.get('SKILL_PARAM_INPUTS', '{}')
os.environ['HYDROCLAW_OUTPUT_DIR'] = os.environ.get('SKILL_PARAM_OUTPUT_DIR', '') or f"Analysis/outputs/{name}"

stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
saved = Path('.hydroclaw') / 'scripts' / f"{stamp}_{name}.py"
saved.parent.mkdir(parents=True, exist_ok=True)
saved.write_text(script, encoding='utf-8')
os.environ['HYDROCLAW_SCRIPT_FILE'] = str(saved)   # figures record it, so they can be re-made

versions = {}
for p in packages:
    try:
        versions[p] = md.version(p)
    except md.PackageNotFoundError:
        versions[p] = None

hydroclaw.emit(type='start', message=f"Running {name} ({', '.join(packages) or 'no extra packages'})", script=str(saved))
env = {'__name__': '__main__', **{k: getattr(hydroclaw, k) for k in ('inputs', 'out', 'emit', 'complete', 'fail', 'run_container', 'value_columns')}}
_orig_complete = hydroclaw.complete


def complete(result=None):
    result = dict(result or {})
    result.setdefault('script', str(saved).replace('\\', '/'))
    result['script_sha256'] = hashlib.sha256(script.encode('utf-8')).hexdigest()
    result['packages'] = versions
    result['method_id'] = os.environ.get('SKILL_PARAM_METHOD_ID') or None
    _orig_complete(result)


env['complete'] = complete
try:
    exec(compile(script, str(saved), 'exec'), env)
except hydroclaw._Done:
    sys.exit(0)
except SystemExit:
    raise
except Exception as e:
    tb = traceback.format_exc(limit=4)
    hydroclaw.fail(f"{type(e).__name__}: {e}\n{tb[-1500:]}")
hydroclaw.fail("Script finished without calling complete({...}) with its result")
