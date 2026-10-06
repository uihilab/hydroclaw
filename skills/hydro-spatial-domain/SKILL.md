---
name: hydro-spatial-domain
description: Performs spatial operations like clipping NetCDF grids to polygons, bilinear regridding, and vectorized station extraction.
version: 1.0

inputs:
  - id: input_netcdf
    label: Input NetCDF Grid
    type: file
    required: true
    formats: [NetCDF]
    description: Gridded hydrology data (e.g., AORC, NLDAS-3) to be clipped or regridded.
  - id: input_geojson
    label: Boundary Polygon
    type: file
    required: false
    formats: [GeoJSON]
    description: Polygon boundary for spatial masking.
  - id: target_grid
    label: Target Regridding Grid
    type: file
    required: false
    formats: [NetCDF]
    description: Target grid to which the input grid should be aligned.
  - id: station_points
    label: Station Locations
    type: file
    required: false
    formats: [CSV, GeoJSON]
    description: List of station points (lat/lon) for extraction.

outputs:
  - id: processed_netcdf
    label: Processed NetCDF
    path: Data/processed/
    format: NetCDF
    description: Clipped or aligned NetCDF spatial grid.
  - id: station_data
    label: Extracted Station Data
    path: Data/processed/
    format: CSV
    description: Time series or points extracted for specific stations.

creates_directories:
  - Data/processed/

requires:
  skills: []
  packages: [numpy, pandas, xarray, scipy]
  credentials: []
  system: []

handoff_to:
  - skill: hydro-maps-output
    via: processed_netcdf
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: geo.basin.delineate (py-pynhd), transform.regrid (py-xarray-regrid). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill performs fast spatial operations including clipping NetCDF grids to GeoJSON polygons using a numpy-based ray-casting algorithm, bilinear regridding of NetCDF files using scipy, and optimized file-centric station data extraction from multiple NetCDF files.

### What you need before running this skill
1. Input NetCDF files containing gridded spatial data.
2. A GeoJSON file with polygon boundaries (if masking) or a target NetCDF grid (if regridding).
3. Required Python packages: numpy, pandas, xarray, scipy.

### What this skill produces
- Clipped or aligned NetCDF spatial grids saved to Data/processed/
- Extracted station data (optional)

### Directory structure created
```
Data/
  processed/
```

### Passing output to the next skill
The processed NetCDF files are saved in Data/processed/ and can be read by mapping or plotting skills using xarray.

# Spatial Domain Processing

A skill to perform fast spatial operations: clipping NetCDF grids to GeoJSON polygons without shapely, bilinear regridding, and optimized file-centric station extraction.

## When to use this skill
- Clipping a NetCDF grid to a GeoJSON polygon to compute masked spatial means.
- Regridding two 1km grids (like AORC and NLDAS-3) to the same resolution to compute spatial error bias maps.
- Extracting multiple station points from hundreds of NetCDF files efficiently.

## 1. Fast Numpy Ray-Casting PIP
Used to build spatial masks from GeoJSON boundaries quickly (from `domains.py`):

```python
import numpy as np

def _pip_numpy(lon_grid: np.ndarray, lat_grid: np.ndarray, rings: list) -> np.ndarray:
    mask = np.zeros(lon_grid.shape, dtype=bool)
    for ring in rings:
        vx = np.array([v[0] for v in ring])
        vy = np.array([v[1] for v in ring])
        n  = len(vx)
        inside = np.zeros(lon_grid.shape, dtype=bool)
        j = n - 1
        for i in range(n):
            xi, yi = vx[i], vy[i]
            xj, yj = vx[j], vy[j]
            cond = ((vy[i] > lat_grid) != (vy[j] > lat_grid)) & \
                   (lon_grid < (xj - xi) * (lat_grid - yi) / (yj - yi + 1e-12) + xi)
            inside ^= cond
            j = i
        mask |= inside
    return mask

def masked_spatial_mean(data_2d: np.ndarray, mask: np.ndarray) -> float:
    vals = data_2d[mask]
    vals = vals[np.isfinite(vals)]
    return float(np.nanmean(vals)) if vals.size > 0 else np.nan
```

## 2. Bilinear Regridding
Align grids using Scipy's `RegularGridInterpolator` (from `regrid.py`):

```python
from scipy.interpolate import RegularGridInterpolator

def bilinear_regrid(src_lats, src_lons, src_data, tgt_lats, tgt_lons, method='linear', fill_value=np.nan):
    if src_lats[0] > src_lats[-1]:
        src_lats = src_lats[::-1]
        src_data = src_data[::-1, :]

    interp = RegularGridInterpolator(
        (src_lats, src_lons), src_data,
        method=method, bounds_error=False, fill_value=fill_value,
    )
    tgt_lon_2d, tgt_lat_2d = np.meshgrid(tgt_lons, tgt_lats)
    pts = np.column_stack([tgt_lat_2d.ravel(), tgt_lon_2d.ravel()])
    return interp(pts).reshape(len(tgt_lats), len(tgt_lons))
```

## 3. File-Centric Vectorized Station Extraction
Instead of looping over stations and opening files, open each file once and extract all stations (from `ghcn.py`):

```python
import xarray as xr

# Open file once
with xr.open_dataset(fp) as ds:
    lats, lons, arr = ds['lat'].values, ds['lon'].values, ds['var'].values
    
    # Evaluate interpolator at ALL stations at once
    interp = RegularGridInterpolator((lats, lons), arr, bounds_error=False, fill_value=np.nan)
    station_pts = np.column_stack([station_lats, station_lons])
    vals = interp(station_pts)  # shape: (N_stations,)
```

## Outputs
Clipped and aligned NetCDF spatial grids saved to `Data/processed/`.
