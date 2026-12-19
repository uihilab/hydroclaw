"""
compute/skills/_shared/hydroclaw.py
Helpers for method scripts run by hydro-run-python (and importable by skills):
  inputs()           the `inputs` object passed to run_method (dict)
  out(name)          path for an output file in this run's output directory
  emit(**fields)     progress line
  complete(result)   final result line (type: complete); ends the script
  fail(message)      final error line (type: error); ends the script
  run_container(image, command, ...)  one command in a published model image (Docker,
                     Podman, Apptainer or Singularity);
                     complete() records the image digest of every container run

Importing it also checks every figure a script saves against the figure
rules (figure_checks.py), and complete() reports any problems found.
"""
import json
import re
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
ENGINES = ("docker", "podman", "apptainer", "singularity")


def _cli(engine, *args, timeout=None):
    import subprocess
    return subprocess.run([engine, *args], capture_output=True, text=True, timeout=timeout)


def _docker(*args, timeout=None):
    return _cli("docker", *args, timeout=timeout)


def container_engine():
    """The container engine for this machine: Docker or Podman when its engine answers, else
    Apptainer or Singularity (the engines HPC clusters offer, which need no daemon).
    HYDROCLAW_CONTAINER_ENGINE names one engine to use instead."""
    import shutil
    want = os.environ.get("HYDROCLAW_CONTAINER_ENGINE", "").strip().lower()
    if want and want not in ENGINES:
        fail(f"HYDROCLAW_CONTAINER_ENGINE must be one of {', '.join(ENGINES)}, not {want}")
    tried = []
    for engine in ([want] if want else ENGINES):
        if not shutil.which(engine):
            tried.append(f"{engine}: not installed")
            continue
        if engine in ("docker", "podman"):
            fmt = "{{.Server.Version}}" if engine == "docker" else "{{.Version}}"
            if _cli(engine, "version", "--format", fmt, timeout=30).returncode != 0:
                tried.append(f"{engine}: installed, but its engine is not running")
                continue
        elif _cli(engine, "--version", timeout=30).returncode != 0:
            tried.append(f"{engine}: installed, but it does not run")
            continue
        return engine
    fail("This method runs in a container, and no container engine is usable here (" + "; ".join(tried) + ")")


def _host_path(path):
    """A path as the container engine's host sees it. When HydroClaw itself runs in a container
    and starts model containers through the host's Docker, HYDROCLAW_MOUNT_MAP gives
    'container_prefix=host_prefix' pairs (separated by ';') to translate the mount."""
    text = str(path)
    for pair in filter(None, os.environ.get("HYDROCLAW_MOUNT_MAP", "").split(";")):
        inside, _, host = pair.partition("=")
        inside = inside.rstrip("/")
        if inside and host and (text == inside or text.startswith(inside + "/")):
            return host.rstrip("/") + text[len(inside):]
    return text


def _prepare_image(engine, image):
    """Make the image runnable on this machine and describe it: Docker or Podman pull it if it is
    absent; Apptainer or Singularity convert it once to a .sif in HYDROCLAW_IMAGE_DIR."""
    if engine in ("docker", "podman"):
        if _cli(engine, "image", "inspect", image, timeout=60).returncode != 0:
            emit(type="progress", message=f"Pulling {image.split('@')[0]} with {engine} (first use of this image)")
            pulled = _cli(engine, "pull", image)
            if pulled.returncode != 0:
                fail(f"{engine} pull {image} failed: {(pulled.stderr or pulled.stdout)[-800:]}")
        info = _cli(engine, "image", "inspect", "--format", "{{json .RepoDigests}}|{{.Id}}", image, timeout=60).stdout.strip()
        digests, _, image_id = info.partition("|")
        return {"repo_digests": json.loads(digests or "[]"), "image_id": image_id}
    import re
    ref = image if "://" in image else f"docker://{image}"
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", image.split("@")[0])
    digest = image.split("@sha256:")[1][:12] if "@sha256:" in image else "latest"
    images = Path(os.environ.get("HYDROCLAW_IMAGE_DIR") or Path.home() / ".hydroclaw" / "images")
    images.mkdir(parents=True, exist_ok=True)
    sif = images / f"{name}_{digest}.sif"
    if not sif.exists():
        emit(type="progress", message=f"Converting {image.split('@')[0]} to {sif.name} with {engine} (first use of this image)")
        part = sif.with_suffix(".sif.part")
        pulled = _cli(engine, "pull", "--force", str(part), ref)
        if pulled.returncode != 0:
            part.unlink(missing_ok=True)
            fail(f"{engine} pull {ref} failed: {(pulled.stderr or pulled.stdout)[-800:]}")
        part.replace(sif)
    return {"repo_digests": [image] if "@sha256:" in image else [], "sif": str(sif), "sif_bytes": sif.stat().st_size}


def stage_image(image):
    """Fetch an image ahead of the step that runs it (a cluster's login node, before the job)."""
    engine = container_engine()
    return {"engine": engine, "image": image, **_prepare_image(engine, image)}


def run_container(image, command, workdir=None, network=False, env=None, timeout=None, entrypoint=None):
    """Run one command in a published model image with only workdir mounted (at /work).

    Docker or Podman run the image directly; on a cluster without them, Apptainer or
    Singularity convert it once to a .sif file (HYDROCLAW_IMAGE_DIR, default
    ~/.hydroclaw/images) and run that. The image is pulled only now, when a step that needs
    it runs. The network is off unless the method needs it (a model that downloads its own
    reference data). HYDROCLAW_CONTAINER_GPU=1 passes the GPUs through. The engine, image
    digest, command and network setting are recorded in the step's result, so a rerun can
    use the same image. Returns the command's stdout.
    """
    import time
    engine = container_engine()
    work = Path(workdir or os.environ.get("HYDROCLAW_OUTPUT_DIR", "Analysis/outputs")).resolve()
    work.mkdir(parents=True, exist_ok=True)
    command = [command] if isinstance(command, str) else list(command)
    gpu = os.environ.get("HYDROCLAW_CONTAINER_GPU", "").lower() in ("1", "true", "yes")
    record = {"engine": engine, "image": image, "network": bool(network)}
    if engine in ("docker", "podman"):
        record.update(_prepare_image(engine, image))
        # --mount, not -v: a Windows source path (C:\...) has a colon that -v would split on.
        cmd = ["run", "--rm", "--mount", f"type=bind,source={_host_path(work)},target=/work", "-w", "/work"]
        if not network:
            cmd += ["--network", "none"]
        if gpu:
            cmd += ["--gpus", "all"] if engine == "docker" else ["--device", "nvidia.com/gpu=all"]
        for k, v in (env or {}).items():
            cmd += ["-e", f"{k}={v}"]
        if entrypoint:
            cmd += ["--entrypoint", entrypoint]
        cmd += [image, *command]
    else:
        prepared = _prepare_image(engine, image)
        sif = Path(prepared["sif"])
        record.update(prepared)
        base = ["--containall", "--cleanenv", "--bind", f"{work}:/work", "--pwd", "/work"]
        if gpu:
            base.append("--nv")
        if not network:
            # Unprivileged Apptainer cannot always detach the network; test it once and record the outcome.
            probe = _cli(engine, "exec", *base, "--net", "--network", "none", str(sif), "true", timeout=300)
            isolated = probe.returncode == 0
            if not isolated:
                plain = _cli(engine, "exec", *base, str(sif), "true", timeout=300)
                if plain.returncode != 0:
                    fail(f"{engine} cannot start {image.split('@')[0]} on this machine: {(plain.stderr or plain.stdout)[-800:]}")
            record["network_isolated"] = isolated
            if isolated:
                base += ["--net", "--network", "none"]
            else:
                emit(type="progress", message=f"{engine} cannot turn the network off for this user; the container shares the host's network")
        for k, v in (env or {}).items():
            base += ["--env", f"{k}={v}"]
        # 'run' follows the image's entrypoint as docker run does; 'exec' replaces it.
        cmd = ["exec", *base, str(sif), entrypoint, *command] if entrypoint else ["run", *base, str(sif), *command]
    emit(type="progress", message=f"Running {image.split('@')[0]} with {engine}")
    t0 = time.time()
    run = _cli(engine, *cmd, timeout=timeout)
    (work / "container.log").write_text((run.stdout or "") + "\n--- stderr ---\n" + (run.stderr or ""), encoding="utf-8")
    record.update(command=command, entrypoint=entrypoint, seconds=round(time.time() - t0, 1), exit_code=run.returncode)
    _CONTAINERS.append(record)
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


class OutPath(str):
    """An output path that is a str (scripts concatenate and format it) and also answers Path methods
    (write_text, open, parent, exists...), since agents write either form."""

    def __getattr__(self, attr):
        return getattr(Path(str(self)), attr)

    def __truediv__(self, other):
        return OutPath(Path(str(self)) / other)

    def __fspath__(self):
        return str(self)


def out(name):
    d = Path(os.environ.get("HYDROCLAW_OUTPUT_DIR", "Analysis/outputs"))
    d.mkdir(parents=True, exist_ok=True)
    return OutPath(d / name)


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


# ── Which numeric columns can hold a series' values ─────────────────────────────────────────────────────────────
# A file with several numeric columns is not ambiguous when the others are years, dates, ids or 0/1 flags (a peaks
# file has water_year and qualification flags beside flow_cfs). Scripts that pick "the one numeric column" narrow
# their candidates with this before asking for the column.
_META_COLUMN = re.compile(r'(^|[_\s])(water_?year|year|yr|wy|month|day|doy|date|datetime|time|hour|minute|id|site|site_no|'
                          r'station|lat|lon|latitude|longitude|code|qualifier)$', re.I)


def value_columns(names, frame):
    """The candidates in names that can be values: not year/date/id-like by name and not 0/1 flags. frame[c] gives a
    column's values (a DataFrame, or a dict of lists). Unchanged when one or none remain."""
    names = list(names)
    if len(names) <= 1:
        return names
    keep = []
    for c in names:
        if _META_COLUMN.search(str(c)):
            continue
        vals = set()
        try:
            for v in list(frame[c])[:5000]:
                s = str(v).strip()
                if s not in ('', 'nan', 'NaN', 'NA', 'None'):
                    vals.add(float(s))
        except (TypeError, ValueError, KeyError):
            vals = None
        if vals and vals <= {0.0, 1.0}:
            continue
        keep.append(c)
    return keep if len(keep) >= 1 else names


if __name__ == "__main__" and len(sys.argv) == 3 and sys.argv[1] == "stage-image":
    # python hydroclaw.py stage-image IMAGE: fetch an image before the step that runs it
    print(json.dumps({"type": "complete", **stage_image(sys.argv[2])}), flush=True)
