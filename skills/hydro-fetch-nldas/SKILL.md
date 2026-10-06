---
name: hydro-fetch-nldas
description: Fetch and standardize NLDAS-3 Phase 3 forcing data from NASA GES DISC.
version: 1.1

inputs:
  - id: time_range
    label: Time Range
    type: string
    required: true
    formats: [YYYY-MM-DD/YYYY-MM-DD]
    description: ISO date range to download, e.g. 2000-01-01/2020-12-31.
  - id: domain_bounds
    label: Domain Bounding Box
    type: string
    required: false
    formats: [bbox]
    description: "west,south,east,north in decimal degrees. Default: Southern US (-100,25,-75,38)."

outputs:
  - id: nldas_data
    label: NLDAS NetCDF files
    path: Data/raw/nldas/
    format: NetCDF
    description: Daily NLDAS NetCDF files standardized to match AORC structure.
  - id: manifest
    label: Data Manifest
    path: Data/raw/nldas/manifest.json
    format: JSON
    description: Coverage report — total days, gap list, coverage percentage.

creates_directories:
  - Data/raw/nldas/

requires:
  skills: []
  packages: [numpy, pandas, xarray, requests]
  credentials: [NASA Earthdata login — .netrc must contain machine urs.earthdata.nasa.gov]
  system: []

handoff_to:
  - skill: hydro-fetch-aorc
    condition: both datasets needed for comparison
  - skill: hydro-analysis-replication
    condition: data already present, moving to analysis
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.forcing.gridded; NLDAS through the js-hydrolang-data method (needs NASA Earthdata credentials). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Data Path Resolution (resolve before proceeding)

Determine the data directory in this order — stop at the first that applies:

1. **Workspace-local** (preferred): Check if `Data/raw/nldas/` already exists inside the current project directory. If yes, use it — no env var needed.
2. **Env override**: If `HYDRO_DATA_DIR` is set in the environment, data lives at `$HYDRO_DATA_DIR/nldas/`.
3. **Prompt user**: If neither above applies, ask: *"Where should NLDAS-3 data be stored? I'll use `Data/raw/nldas/` inside this project by default, or you can provide an external path."* Use their answer; default to `Data/raw/nldas/` in the project workspace if they say nothing.

Never fail with "env var not set" — the workspace is always a valid fallback.

## Preconditions
Check ALL of the following before doing anything. Stop and report clearly if any fail — do not guess or proceed.

- [ ] Data path resolved (see above — workspace, env var, or user-provided)
- [ ] `~/.netrc` contains an entry for `machine urs.earthdata.nasa.gov` — run: `Select-String 'urs.earthdata.nasa.gov' ~/.netrc` (Windows) or `grep urs.earthdata.nasa.gov ~/.netrc` (Unix)
- [ ] Network reachable: `curl -s -o /dev/null -w "%{http_code}" https://urs.earthdata.nasa.gov` returns 200 or 302
- [ ] Python packages importable: `python -c "import xarray, requests, numpy, pandas"`

If any precondition fails, report which one failed and what the user must do to fix it. Do not proceed.

## Already-done check
Before fetching anything, check `PATCH /api/projects/workflow` state:
1. Call `GET /api/projects/workflow?path=<project_path>`
2. If `"hydro-fetch-nldas"` is in `completed` AND `Data/raw/nldas/manifest.json` exists:
   - Read the manifest and report: total days, coverage %, gap list
   - Ask: "NLDAS data already fetched (coverage: X%). Proceed with existing data, or force re-download?"
   - Do NOT re-download unless the user explicitly says to

## Skill Contract

### What this skill does
Downloads NLDAS-3 Phase 3 daily forcing from NASA S3 via HydroLang's `hydro.data.retrieve()`. Writes daily `.nc` files to `dataDir` and a `manifest.json` coverage report when done.

### How to invoke this skill
Call the executor — do NOT spawn node or python directly:

```http
POST /api/hydro-fetch/run
Content-Type: application/json

{
  "skillId": "hydro-fetch-nldas",
  "projectPath": "<absolute path to project>",
  "payload": {
    "dataDir": "<resolved data path>/nldas",
    "year": 2020,
    "month": 6
  }
}
```

Response is an **SSE stream**. Each line is a JSON event:
- `{ "type": "job_started", "jobId": "...", "pid": ..., "runtime": "node" }`
- `{ "type": "progress", "day": "2020-06-01", "index": 1, "total": 30, "sizeMB": 640, "status": "downloaded" }`
- `{ "type": "skip", "day": "...", ... }` — file already exists, skipped
- `{ "type": "error", "day": "...", "message": "..." }` — single day failed, not fatal
- `{ "type": "summary", "downloaded": 28, "skipped": 2, "failed": 0 }`
- `{ "type": "job_complete", "exitCode": 0 }` — done

To abort: `DELETE /api/hydro-fetch/jobs/<jobId>`

### Pre-flight (handled by executor before spawning)
- Runtime `node` found? If not → 503 before any spawn
- Payload has `dataDir`? If not → 400
- Singleton: only one NLDAS job per project at a time → 409 if already running

### What this skill produces
- `<dataDir>/NLDAS_FOR0010_D.A{YYYYMMDD}.030.beta.nc` — one per day
- `<dataDir>/manifest.json` — coverage summary

### Passing output to the next skill
Read `manifest.json.coveragePct`. If ≥ 80%, PATCH workflow state `completed: ["hydro-fetch-nldas"]` and proceed. If < 80%, surface the gap list and ask the user before continuing.


# NLDAS-3 Fetch and Process

A skill to download and standardize NLDAS-3 Phase 3 forcing data from NASA GES DISC to match AORC structure.

## Dataset Characteristics
- **Resolution:** 0.01 degree (~1 km) spatial resolution, daily frequency.
- **Available Variables:** Rainf, Tair, SWdown, LWdown, PSurf, Qair, Wind_E, Wind_N.
- **Authentication:** Requires Earthdata login and `.netrc` setup.
- **Download Pattern:** Follows `get_nldas.js` / `get_nldas_monthly.js` logic.

## Processing Pipeline
Variables from `loaders.py` are mapped to standardize NLDAS names to AORC names. Unit conversions are applied.

### NLDAS Variables and Conversions
```python
NLDAS_VARS = {
    'precip':             ('Rainf',   'sum'),    # kg/m2/s -> *86400 for mm/day
    'temp':               ('Tair',    'mean'),   # K
    'shortwave':          ('SWdown',  'mean'),   # W/m2
    'longwave':           ('LWdown',  'mean'),   # W/m2
    'pressure':           ('PSurf',   'mean'),   # Pa
    'specific_humidity':  ('Qair',    'mean'),   # kg/kg
    'u_wind':             ('Wind_E',  'mean'),   # m/s @ 10m
    'v_wind':             ('Wind_N',  'mean'),   # m/s @ 10m
}
```

Precipitation unit conversion:
```python
# kg/m2/s to mm/day
if 's' in units.lower() or 'kg' in units.lower():
    val *= 86400.0
```

## Output
Saves daily NetCDF files to `Data/raw/nldas/`.
