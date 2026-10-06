"""
compute/skills/_shared/hydroclaw.py
Helpers for method scripts run by hydro-run-python (and importable by skills):
  inputs()           the `inputs` object passed to run_method (dict)
  out(name)          path for an output file in this run's output directory
  emit(**fields)     progress line
  complete(result)   final result line (type: complete); ends the script
  fail(message)      final error line (type: error); ends the script
"""
import json
import os
import sys
from pathlib import Path


def emit(**fields):
    print(json.dumps(fields, default=str), flush=True)


def fail(message):
    emit(type="error", message=str(message))
    sys.exit(1)


class _Done(Exception):
    pass


def complete(result=None):
    result = dict(result or {})
    result["type"] = "complete"
    print(json.dumps(result, default=str), flush=True)
    raise _Done()


def inputs():
    raw = os.environ.get("HYDROCLAW_INPUTS") or os.environ.get("SKILL_PARAM_INPUTS") or "{}"
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        fail("inputs must be a JSON object")


def out(name):
    d = Path(os.environ.get("HYDROCLAW_OUTPUT_DIR", "Analysis/outputs"))
    d.mkdir(parents=True, exist_ok=True)
    return str(d / name)
