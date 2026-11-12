"""
compute/skills/_shared/hydroclaw.py
Helpers for method scripts run by hydro-run-python (and importable by skills):
  inputs()           the `inputs` object passed to run_method (dict)
  out(name)          path for an output file in this run's output directory
  emit(**fields)     progress line
  complete(result)   final result line (type: complete); ends the script
  fail(message)      final error line (type: error); ends the script
  run_container(image, command, ...)  one command in a published model image (Docker);
                     complete() records the image digest of every container run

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
    if _CONTAINERS:
        result.setdefault("containers", _CONTAINERS)
    result["type"] = "complete"
    found = _figure_problems()
    if found:
        result["figure_checks"] = found
    print(json.dumps(result, default=str), flush=True)
    raise _Done()


_CONTAINERS = []


def _docker(*args, timeout=None):
    import subprocess
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)


def run_container(image, command, workdir=None, network=False, env=None, timeout=None, entrypoint=None):
    """Run one command in a published model image with only workdir mounted (at /work).

    The image is pulled only now, when a step that needs it runs. The network is off
    unless the method needs it (a model that downloads its own reference data). The
    image digest, command and network setting are recorded in the step's result, so a
    rerun can use the same image. Returns the command's stdout.
    """
    import shutil
    import time
    if not shutil.which("docker"):
        fail("This method runs in a container, and Docker is not installed on this machine")
    if _docker("version", "--format", "{{.Server.Version}}", timeout=30).returncode != 0:
        fail("This method runs in a container, and the Docker engine is not running")
    if _docker("image", "inspect", image, timeout=60).returncode != 0:
        emit(type="progress", message=f"Pulling {image.split('@')[0]} (first use of this image)")
        pulled = _docker("pull", image)
        if pulled.returncode != 0:
            fail(f"docker pull {image} failed: {(pulled.stderr or pulled.stdout)[-800:]}")
    info = _docker("image", "inspect", "--format", "{{json .RepoDigests}}|{{.Id}}", image, timeout=60).stdout.strip()
    digests, _, image_id = info.partition("|")
    work = Path(workdir or os.environ.get("HYDROCLAW_OUTPUT_DIR", "Analysis/outputs")).resolve()
    work.mkdir(parents=True, exist_ok=True)
    cmd = ["run", "--rm", "-v", f"{work}:/work", "-w", "/work"]
    if not network:
        cmd += ["--network", "none"]
    for k, v in (env or {}).items():
        cmd += ["-e", f"{k}={v}"]
    if entrypoint:
        cmd += ["--entrypoint", entrypoint]
    cmd += [image, *([command] if isinstance(command, str) else command)]
    emit(type="progress", message=f"Running {image.split('@')[0]} in a container")
    t0 = time.time()
    run = _docker(*cmd, timeout=timeout)
    (work / "container.log").write_text((run.stdout or "") + "\n--- stderr ---\n" + (run.stderr or ""), encoding="utf-8")
    _CONTAINERS.append({
        "image": image,
        "repo_digests": json.loads(digests or "[]"),
        "image_id": image_id,
        "command": cmd[cmd.index(image) + 1:],
        "network": bool(network),
        "seconds": round(time.time() - t0, 1),
        "exit_code": run.returncode,
    })
    if run.returncode != 0:
        fail(f"The container exited with code {run.returncode}: {(run.stderr or run.stdout)[-1500:]}")
    return run.stdout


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
    import figure_data
    if getattr(Figure.savefig, "_hc_checked", False):
        return
    original = Figure.savefig

    def savefig(self, fname, *args, **kwargs):
        figure_checks.tidy_date_axes(self)
        out = original(self, fname, *args, **kwargs)
        figure_checks.after_save(self, fname, kwargs)
        # data and source beside the image, for the interactive viewer and re-runs
        figure_data.export(self, fname)
        return out

    savefig._hc_checked = True
    Figure.savefig = savefig


_install_figure_checks()
