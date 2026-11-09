"""
compute/skills/_shared/hydroclaw.py
Helpers for method scripts run by hydro-run-python (and importable by skills):
  inputs()           the `inputs` object passed to run_method (dict)
  out(name)          path for an output file in this run's output directory
  emit(**fields)     progress line
  complete(result)   final result line (type: complete); ends the script
  fail(message)      final error line (type: error); ends the script

Importing it also checks every figure a script saves against the figure
rules (figure_checks.py), and complete() reports any problems found.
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
    found = _figure_problems()
    if found:
        result["figure_checks"] = found
    print(json.dumps(result, default=str), flush=True)
    raise _Done()


def inputs():
    raw = os.environ.get("HYDROCLAW_INPUTS") or os.environ.get("SKILL_PARAM_INPUTS") or "{}"
    try:
        p = json.loads(raw)
    except json.JSONDecodeError:
        fail("inputs must be a JSON object")
    # A study scope gives bbox as {west, south, east, north}; method scripts read [w, s, e, n].
    b = p.get("bbox") if isinstance(p, dict) else None
    if isinstance(b, dict):
        keys = next((k for k in (("west", "south", "east", "north"), ("minx", "miny", "maxx", "maxy"), ("xmin", "ymin", "xmax", "ymax")) if all(x in b for x in k)), None)
        if keys is None:
            fail(f"bbox must be [west, south, east, north] or have west/south/east/north keys, got {b}")
        p["bbox"] = [float(b[k]) for k in keys]
    return p


def out(name):
    d = Path(os.environ.get("HYDROCLAW_OUTPUT_DIR", "Analysis/outputs"))
    d.mkdir(parents=True, exist_ok=True)
    return str(d / name)


def _figure_problems():
    mod = sys.modules.get("figure_checks")
    return list(mod.FOUND) if mod else []


def _install_figure_checks():
    """Wrap Figure.savefig so each saved figure is checked (see figure_checks.py)."""
    try:
        import matplotlib
        matplotlib.use("Agg")
        from matplotlib.figure import Figure
    except Exception:
        return
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import figure_checks
    if getattr(Figure.savefig, "_hc_checked", False):
        return
    original = Figure.savefig

    def savefig(self, fname, *args, **kwargs):
        figure_checks.tidy_date_axes(self)
        out = original(self, fname, *args, **kwargs)
        figure_checks.after_save(self, fname, kwargs)
        return out

    savefig._hc_checked = True
    Figure.savefig = savefig


_install_figure_checks()
