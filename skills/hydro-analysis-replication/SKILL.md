---
name: hydro-analysis-replication
description: Replicates an existing hydrological analysis from one dataset or basin to another.
version: 1.0

inputs:
  - id: source_analysis
    label: Source Analysis
    type: directory
    required: true
    formats: [Python, Jupyter, R, NetCDF]
    description: Existing analysis scripts and result files.
  - id: target_dataset
    label: Target Dataset
    type: file
    required: true
    formats: [NetCDF]
    description: The new dataset or basin to apply the analysis to.

outputs:
  - id: replicated_script
    label: Replicated Script
    path: Scripts/
    format: Python
    description: Adapted, runnable version of the analysis for the new context.
  - id: target_results
    label: Target Results
    path: Results/
    format: NetCDF
    description: Outputs from the adapted analysis.

creates_directories:
  - Results/<target_name>/

requires:
  skills: []
  packages: [xarray, sciwrid, pandas, numpy]
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
This skill generates an adapted, runnable version of an existing hydrological analysis for a new target dataset or basin by scanning both datasets and mapping variables, coordinate systems, and time ranges.

### What you need before running this skill
1. Existing analysis scripts in the Scripts/ or Analysis/ directory.
2. Existing analysis results in the Results/ or Outputs/ directory.
3. A source dataset file (if applicable).
4. A new target dataset file (NetCDF format).

### What this skill produces
- Replicated Python script in Scripts/
- Result outputs in Results/<target_name>/ (NetCDF, CSV, etc.)
- Replication report in Results/<target_name>/replication_report.md

### Directory structure created
```
Results/
  <target_name>/
Scripts/
```

### Passing output to the next skill
Subsequent skills can read the replication report or the outputs from the Results/<target_name>/ directory.

# Hydrological Analysis Replication

## Purpose

Given an existing analysis (script, notebook, or result files) and a new target dataset or basin,
this skill produces an adapted, runnable version of that analysis for the new context.

The agent MUST NOT guess variable names, coordinate systems, or time ranges. It must scan both
the source and target datasets with `scan()` before adapting any code.

---

## Workflow

### Step 1 — Read the Existing Analysis

Locate and read ALL of the following in the project:
- `Scripts/` or `Analysis/` directory: Python scripts, Jupyter notebooks (.ipynb), R scripts
- `Results/` or `Outputs/`: summary files, figures, NetCDF outputs that reveal what was computed
- Any CLAUDE.md or README.md describing the project

Extract:
- What dataset was used (filename, source, variables)
- What spatial domain was analyzed (lat/lon bounds or basin name)
- What time period was used
- What the output was (SPI, IDF, bias-corrected precipitation, etc.)
- What Python packages were used

### Step 2 — Scan Both Datasets

For the source dataset (if the file is accessible locally):
```python
from sciwrid import scan
meta_src = scan("path/to/source.nc")
print(meta_src.variable_names, meta_src.bbox, meta_src.timeRange)
```

For the target dataset:
```python
meta_tgt = scan("path/to/target.nc")
print(meta_tgt.variable_names, meta_tgt.bbox, meta_tgt.timeRange)
```

If sciwrid is not available in the execution environment, use xarray:
```python
import xarray as xr
ds_src = xr.open_dataset("source.nc")
ds_tgt = xr.open_dataset("target.nc")
print(ds_src.data_vars, ds_src.coords)
print(ds_tgt.data_vars, ds_tgt.coords)
```

### Step 3 — Variable Name Mapping

Build an explicit mapping between source and target variables. Use this reference table:

| Concept | ERA5 name | CHIRPS name | GFS name | PRISM name | DAYMET name |
|---|---|---|---|---|---|
| Total precipitation | tp | precip | APCP | ppt | prcp |
| 2m temperature | t2m | — | TMP | tmean | tmax/tmin |
| Relative humidity | r | — | RH | — | vp |
| Wind speed 10m | u10, v10 | — | UGRD/VGRD | — | — |
| Soil moisture | swvl1 | — | SOILW | — | — |
| Evapotranspiration | e | — | — | — | — |

If the target variable is not in this table, use exact name from `scan()` output.

### Step 4 — Coordinate System Reconciliation

Check CRS and grid resolution:
```python
import xarray as xr
ds = xr.open_dataset("target.nc")

# Check coordinate names
lat_name = 'lat' if 'lat' in ds.coords else 'latitude' if 'latitude' in ds.coords else 'y'
lon_name = 'lon' if 'lon' in ds.coords else 'longitude' if 'longitude' in ds.coords else 'x'

# Grid resolution
lat_res = abs(float(ds[lat_name][1] - ds[lat_name][0]))
lon_res = abs(float(ds[lon_name][1] - ds[lon_name][0]))
print(f"Grid: {lat_res:.4f} deg x {lon_res:.4f} deg")
```

If grids differ in resolution, regrid using xarray:
```python
# Regrid target to match source resolution
import numpy as np
new_lat = np.arange(bbox_south, bbox_north, src_lat_res)
new_lon = np.arange(bbox_west, bbox_east, src_lon_res)
ds_regridded = ds.interp(lat=new_lat, lon=new_lon, method='linear')
```

### Step 5 — Time Range Adaptation

Extract the time range from the target dataset and adapt the analysis window:
```python
times = ds['time'].values
start = str(times[0])[:10]
end = str(times[-1])[:10]
print(f"Target time range: {start} to {end}")

# If original analysis used a fixed date range, update it:
ds_subset = ds.sel(time=slice('YYYY-MM-DD', 'YYYY-MM-DD'))
```

For climatological analyses requiring at least 30 years of data, warn the user if the target
dataset has fewer than 30 years.

### Step 6 — Generate the Adapted Script

Produce a new Python script saved to `Scripts/replicated_<analysis_name>_<target_name>.py`.

The script MUST:
1. Have a header comment block documenting:
   - Original analysis: source file and basin
   - Adapted for: target file and basin
   - Variable mapping applied
   - Date generated
2. Contain all imports
3. Define all path variables at the top (easy to reconfigure)
4. Run end-to-end without user interaction
5. Save all outputs to `Results/<target_name>/`
6. Print progress messages at each major step

### Step 7 — Present Diff and Request Approval

Before running, show the user:
1. A summary of what changed from the original analysis
2. The variable mapping applied
3. The new spatial domain and time range
4. The output files that will be created

Ask: "Should I run this adapted analysis now?"

### Step 8 — Execute and Save Results

If approved, run the script in the project's Python environment:
```bash
cd /path/to/project
python Scripts/replicated_<analysis_name>_<target_name>.py
```

Save all outputs to `Results/<target_name>/` with descriptive filenames.
Save a replication report to `Results/<target_name>/replication_report.md` documenting:
- What was replicated
- What adaptations were made
- Any warnings or data quality issues
- Output file list

---

## Token Efficiency Notes

- Read scripts before asking the user to describe them
- Scan datasets before asking what variables they contain
- Only ask the user to clarify things that cannot be inferred from the files
- Do not re-read the same file twice
- Cache scan results in variables, not re-scanning

---

## Common Issues and Solutions

**Variable not found in target:**
- Check alternate names from the mapping table
- Check `ds.data_vars` for all available variables
- Ask user to confirm the correct variable before proceeding

**Time coordinate format mismatch:**
```python
import pandas as pd
times = pd.to_datetime(ds['time'].values)  # Handles cftime, numpy datetime64, strings
```

**Memory issues with large files:**
```python
import xarray as xr
ds = xr.open_dataset("large.nc", chunks={'time': 50, 'lat': 100, 'lon': 100})
```

**Different spatial extents:**
- Clip target to source domain: `ds.sel(lat=slice(bbox_south, bbox_north), lon=slice(bbox_west, bbox_east))`
- Warn user if target domain does not fully cover source domain
