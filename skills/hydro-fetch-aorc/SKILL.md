---
name: hydro-fetch-aorc
description: Fetch and process NOAA AORC v1.1 forcing data via AWS S3.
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
  - id: aorc_data
    label: AORC NetCDF files
    path: Data/raw/aorc/
    format: NetCDF
    description: Daily NetCDF files clipped to study domain.
  - id: manifest
    label: Data Manifest
    path: Data/raw/aorc/manifest.json
    format: JSON
    description: Coverage report — total days, gap list, coverage percentage.

creates_directories:
  - Data/raw/aorc/

requires:
  skills: []
  packages: [numpy, pandas, xarray, boto3]
  credentials: []
  system: []

handoff_to:
  - skill: hydro-fetch-nldas
    condition: both datasets needed for comparison
  - skill: hydro-analysis-replication
    condition: data already present, moving to analysis
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.forcing.gridded (hydro-fetch-aorc). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Data Path Resolution (resolve before proceeding)

Determine the data directory in this order — stop at the first that applies:

1. **Workspace-local** (preferred): Check if `Data/raw/aorc/` already exists inside the current project directory. If yes, use it — no env var needed.
2. **Env override**: If `HYDRO_DATA_DIR` is set in the environment, data lives at `$HYDRO_DATA_DIR/aorc/`.
3. **Prompt user**: Ask: *"Where should AORC data be stored? I'll use `Data/raw/aorc/` inside this project by default, or you can provide an external path."* Default to workspace if no answer.

Never fail with "env var not set" — the workspace is always a valid fallback.

## Preconditions
Check ALL of the following before doing anything. Stop and report clearly if any fail.

- [ ] Data path resolved (see above — workspace, env var, or user-provided)
- [ ] S3 reachable (AORC is public, no credentials needed): `aws s3 ls s3://noaa-aorc-chunked/ --no-sign-request` succeeds, OR `curl -s -o /dev/null -w "%{http_code}" https://noaa-aorc-chunked.s3.amazonaws.com/` returns 200/403
- [ ] Python packages importable: `python -c "import xarray, boto3, numpy, pandas"`

If any precondition fails, report which one failed and what the user must do to fix it.

## Already-done check
1. Call `GET /api/projects/workflow?path=<project_path>`
2. If `"hydro-fetch-aorc"` is in `completed` AND `Data/raw/aorc/manifest.json` exists:
   - Read the manifest and report: total days, coverage %, gap list
   - Ask: "AORC data already fetched (coverage: X%). Proceed with existing data, or force re-download?"
   - Do NOT re-download unless the user explicitly says to

## Blocking decision — 2018 Wind Artifact
AORC v1.1 has a **documented structural break in wind speed starting January 2018**. If the requested time range extends past 2017-12-31:
- Always flag this in your response before running
- After fetch, add to the manifest: `"wind_artifact_years": [2018, 2019, 2020]`
- Subsequent analysis skills must mask post-2017 AORC wind

## Completion criteria
This skill is complete when:
- `Data/raw/aorc/manifest.json` exists
- `manifest.total_days >= (requested_days * 0.8)` — 80% coverage threshold
- PATCH `completed: ["hydro-fetch-aorc"]` to workflow state

## Skill Contract

### What this skill does
Downloads NOAA AORC v1.1 daily forcing data from AWS S3 for the requested time range and domain, clips to study domain, writes daily NetCDF files, and produces a manifest.json coverage report.

### What this skill produces
- Daily AORC NetCDF files in `Data/raw/aorc/`
- `Data/raw/aorc/manifest.json` — coverage summary with wind artifact flags

### Passing output to the next skill
Next skill reads daily NetCDF files from `Data/raw/aorc/` and the manifest.



# AORC Fetch and Process

A skill to download and process NOAA's AORC v1.1 (Analysis of Record for Calibration) dataset, the operational baseline forcing for the National Water Model.

## Dataset Characteristics
- **Resolution:** 1 km spatial resolution, hourly frequency (aggregated to daily).
- **Available Variables:** precip, temp, shortwave, longwave, pressure, specific_humidity, u_wind, v_wind.
- **Source:** AWS S3 bucket.

## Fetch Pattern
The data is downloaded via AWS S3 from the NOAA bucket.
Scripts match `get_aorc.js` and `download_aorc_20yr_external.py` logic.

## Processing pipeline
Processing from `loaders.py` handles variable mapping, unit conversions, and physical bound gating to reject corrupted pixels.

### AORC Variables
```python
AORC_VARS = {
    'precip':             ('precip',             'sum'),   # mm/day (needs time sum)
    'temp':               ('temp',               'mean'),  # K
    'shortwave':          ('shortwave',          'mean'),  # W/m2
    'longwave':           ('longwave',           'mean'),  # W/m2
    'pressure':           ('pressure',           'mean'),  # Pa
    'specific_humidity':  ('specific_humidity',  'mean'),  # kg/kg
    'u_wind':             ('u_wind',             'mean'),  # m/s @ 10m
    'v_wind':             ('v_wind',             'mean'),  # m/s @ 10m
}
```

### Physical Bounds Gating
Filters fill-values and erroneous pixels:
```python
_PHYS_BOUNDS = {
    'precip':            (0.0,    200.0),   
    'temp':              (240.0,  330.0),   
    'shortwave':         (0.0,    500.0),   
    'longwave':          (150.0,  550.0),   
    'pressure':          (80000., 110000.), 
    'specific_humidity': (0.0,    0.040),   
    'u_wind':            (-30.0,  30.0),    
    'v_wind':            (-30.0,  30.0),    
}
```

## Known Data Artifacts
- **Wind Speed Structural Break:** AORC has a known structural break in wind speed post-January 2018. When analyzing long-term trends, this artifact must always be flagged and masked.

## Output
Saves daily NetCDF files clipped to the study domain in `Data/raw/aorc/`.
