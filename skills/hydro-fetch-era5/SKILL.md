---
name: hydro-fetch-era5
description: Fetch ERA5 reanalysis variables via Copernicus CDS API.
version: 1.0

inputs:
  - id: year
    label: Year
    type: string
    required: true
    formats: [YYYY]
    description: Year to download.
  - id: month
    label: Month
    type: string
    required: true
    formats: [MM]
    description: Month to download.
  - id: bbox
    label: Bounding Box
    type: string
    required: true
    formats: [North, West, South, East]
    description: Bounding box for the region.

outputs:
  - id: era5_data
    label: ERA5 NetCDF files
    path: Data/raw/era5/
    format: NetCDF
    description: ERA5 variables downloaded for the specified bounding box.

creates_directories:
  - Data/raw/era5/

requires:
  skills: []
  packages: [cdsapi, xarray]
  credentials: [Copernicus CDS API key in ~/.cdsapirc]
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.climate.daily (hydro-open-meteo-fetch, ERA5-based, no key); full ERA5 via CDS needs a ~/.cdsapirc key. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill interacts with the Copernicus CDS API to download ERA5 single-level climate variables, subsetted to a specified bounding box, in NetCDF format.

### What you need before running this skill
1. Copernicus CDS API account and key configured in ~/.cdsapirc.
2. cdsapi and xarray Python packages installed.

### What this skill produces
- ERA5 NetCDF files in Data/raw/era5/

### Directory structure created
```
Data/
  raw/
    era5/
      ...
```

### Passing output to the next skill
Next skill should read the NetCDF files from Data/raw/era5/ using xarray.

# Fetch ERA5 Data

A focused skill designed to fetch ERA5 reanalysis variables via the CDS API.

## When to use this skill

**Use this skill when:**
- Downloading ERA5 climate data (e.g., total_precipitation, 2m_temperature, u10, v10, sp).
- Accessing pressure levels vs single levels from the Copernicus Climate Data Store.

**Key features:**
- Uses the `cdsapi` Python library.
- Supports regional subsetting through bounding boxes.

## Credentials Required

To use this skill, the user must have a CDS account and configure their API key.
1. Register at the Copernicus CDS.
2. Find the API key on the profile page.
3. Save it to `~/.cdsapirc` or set `CDSAPI_URL` and `CDSAPI_KEY` environment variables.

## Quick Start: Fetching Data

```python
import os
import cdsapi

def fetch_era5_monthly_chunk(year, month, bbox, output_dir="Data/raw/era5/"):
    """
    Fetches ERA5 single levels data for a given month and bounding box.
    bbox: [North, West, South, East]
    """
    os.makedirs(output_dir, exist_ok=True)
    c = cdsapi.Client()
    
    filename = f"era5_vars_{year}_{month:02d}.nc"
    output_path = os.path.join(output_dir, filename)
    
    if os.path.exists(output_path):
        print(f"File {filename} already exists. Skipping.")
        return output_path
        
    c.retrieve(
        'reanalysis-era5-single-levels',
        {
            'product_type': 'reanalysis',
            'format': 'netcdf',
            'variable': [
                'total_precipitation', '2m_temperature', 
                '10m_u_component_of_wind', '10m_v_component_of_wind', 
                'surface_pressure'
            ],
            'year': str(year),
            'month': f"{month:02d}",
            'day': [f"{d:02d}" for d in range(1, 32)],
            'time': [f"{h:02d}:00" for h in range(24)],
            'area': bbox, # North, West, South, East
        },
        output_path)
    
    return output_path
```

## Agent Best Practices

1. **Chunk requests:** Always request in monthly chunks to stay within API limits and avoid long queue times.
2. **Verify data:** Verify file integrity (e.g., checksum or simple `xarray.open_dataset` test) after download.
3. **Storage:** Output files should be saved as NetCDF in `Data/raw/era5/`.
