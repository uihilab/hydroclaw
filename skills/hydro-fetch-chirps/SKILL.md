---
name: hydro-fetch-chirps
description: Fetch and optionally subset CHIRPS v2.0 precipitation data from UCSB FTP.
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
    required: false
    formats: [min_lon,max_lon,min_lat,max_lat]
    description: Spatial bounding box to subset the data.

outputs:
  - id: chirps_data
    label: CHIRPS GeoTIFF files
    path: Data/raw/chirps/
    format: GeoTIFF
    description: Downloaded and potentially subsetted CHIRPS precipitation data.

creates_directories:
  - Data/raw/chirps/

requires:
  skills: []
  packages: [xarray, urllib3, gdal]
  credentials: []
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.climate.daily; CHIRPS through the js-hydrolang-data method. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill downloads CHIRPS v2.0 precipitation data from the UCSB FTP server and can optionally subset the global data to a specific spatial bounding box.

### What you need before running this skill
1. xarray, urllib3, and gdal packages installed.
2. Network access to ftp.chg.ucsb.edu.

### What this skill produces
- CHIRPS GeoTIFF or NetCDF files in Data/raw/chirps/

### Directory structure created
```
Data/
  raw/
    chirps/
      ...
```

### Passing output to the next skill
Next skill should read the downloaded GeoTIFF or NetCDF files from Data/raw/chirps/ using xarray or gdal.

# Fetch CHIRPS Data

A focused skill designed to fetch CHIRPS v2.0 precipitation data from the UCSB server.

## When to use this skill

**Use this skill when:**
- Downloading CHIRPS v2.0 precipitation data.
- Accessing daily, monthly, or pentadal products from ftp.chg.ucsb.edu.
- Subsetting downloaded global data spatially.

**Key features:**
- FTP access for UCSB servers.
- Spatial subsetting using `gdal_translate` or `xarray`.

## Quick Start: Fetching Data

```python
import os
import urllib.request

def fetch_chirps_monthly(year, month, output_dir="Data/raw/chirps/"):
    """Fetches global monthly CHIRPS data for a given year and month."""
    os.makedirs(output_dir, exist_ok=True)
    
    # Construct the FTP path (example for monthly data)
    # Format: ftp://ftp.chg.ucsb.edu/pub/org/chg/products/CHIRPS-2.0/global_monthly/tifs/
    # Filename format: chirps-v2.0.YYYY.MM.tif.gz
    filename = f"chirps-v2.0.{year}.{month:02d}.tif.gz"
    url = f"ftp://ftp.chg.ucsb.edu/pub/org/chg/products/CHIRPS-2.0/global_monthly/tifs/{filename}"
    output_path = os.path.join(output_dir, filename)
    
    if os.path.exists(output_path):
        print(f"File {filename} already exists. Skipping download.")
        return output_path
        
    print(f"Downloading {filename}...")
    urllib.request.urlretrieve(url, output_path)
    return output_path

# Example Usage
# fetch_chirps_monthly(2023, 1)
```

## Advanced: Spatial Subsetting

After downloading, you can subset the data to your specific region to save space and memory.

```python
import xarray as xr

def subset_chirps_xarray(file_path, min_lon, max_lon, min_lat, max_lat):
    """Subsets a CHIRPS dataset using xarray."""
    ds = xr.open_dataset(file_path, engine="rasterio")
    # Note: CHIRPS global typically spans -180 to 180 lon, -50 to 50 lat
    subset = ds.sel(x=slice(min_lon, max_lon), y=slice(max_lat, min_lat)) 
    
    out_path = file_path.replace(".tif", "_subset.tif")
    subset.rio.to_raster(out_path)
    return out_path
```

## Agent Best Practices

1. **Check for existing files:** Check if the file already exists before downloading to save bandwidth.
2. **Parallelize:** Use parallel downloads (e.g., using `concurrent.futures`) for multi-year ranges.
3. **Data format:** CHIRPS data is typically provided as gzipped GeoTIFFs or NetCDFs. Decompress if required by the workflow.
