---
name: hydro-spatial-analysis
description: Performs general spatial operations on gridded and vector hydrology data including reprojection, resampling, zonal statistics, DEM analysis, and watershed delineation.
version: 1.0

inputs:
  - id: input_raster
    label: Input Raster
    type: file
    required: true
    formats: [GeoTIFF, NetCDF]
    description: Input raster file.
  - id: vector_boundaries
    label: Vector Boundaries
    type: file
    required: false
    formats: [GeoJSON, Shapefile]
    description: Optional vector boundaries.
  - id: dem
    label: DEM Raster
    type: file
    required: false
    formats: [GeoTIFF]
    description: Optional DEM for watershed operations.

outputs:
  - id: reprojected
    label: Reprojected Raster
    path: Data/processed/spatial/
    format: GeoTIFF
    description: Reprojected raster.
  - id: zonal_stats
    label: Zonal Statistics
    path: Data/processed/spatial/
    format: CSV
    description: Zonal statistics.
  - id: watershed_boundary
    label: Watershed Boundary
    path: Data/processed/spatial/
    format: GeoJSON
    description: Delineated watershed boundary.

creates_directories:
  - Data/processed/spatial/

requires:
  skills: []
  packages: [numpy, geopandas, rasterio, xarray, scipy, pysheds]
  credentials: []
  system: []

handoff_to:
  - skill: hydro-maps-output
    via: reprojected.tif
  - skill: hydro-spatial-domain
    via: watershed_boundary.geojson
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: geo.basin.delineate (py-pynhd), geo.zonal_stats (py-rasterstats). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill performs spatial preprocessing including reprojecting between CRS, resampling rasters, computing zonal statistics over polygons, and deriving watersheds from a DEM using pysheds.

### What you need before running this skill
- Raster input file
- Optional vector boundaries
- pysheds package for watershed delineation

### What this skill produces
- Reprojected raster (reprojected.tif)
- Zonal statistics (zonal_stats.csv)
- Watershed boundary (watershed_boundary.geojson)
All outputs are saved to Data/processed/spatial/.

### Directory structure created
```
Data/
  processed/
    spatial/
```

### Passing output to the next skill
The outputs reprojected.tif and watershed_boundary.geojson can be handed off to hydro-maps-output and hydro-spatial-domain respectively.

# Spatial Analysis Implementation

## Reprojection
Reproject a raster to EPSG:4326 using rasterio.warp.reproject.

## Zonal Statistics
Compute zonal statistics (mean, max, std, sum) over polygons.

```python
import rasterio
from rasterio.mask import mask
import geopandas as gpd
import numpy as np
import pandas as pd
import os

def zonal_stats(raster_path, vector_path, stat='mean'):
    gdf = gpd.read_file(vector_path).to_crs('EPSG:4326')
    results = []
    with rasterio.open(raster_path) as src:
        for idx, row in gdf.iterrows():
            geom = [row.geometry.__geo_interface__]
            out_image, _ = mask(src, geom, crop=True, nodata=np.nan)
            values = out_image[0].ravel()
            values = values[~np.isnan(values)]
            results.append({'id': idx, stat: getattr(np, stat)(values) if len(values) > 0 else np.nan})
    
    os.makedirs('Data/processed/spatial/', exist_ok=True)
    df = pd.DataFrame(results)
    df.to_csv('Data/processed/spatial/zonal_stats.csv', index=False)
    return df
```

## Watershed Delineation
Watershed delineation from DEM using pysheds: Grid.from_raster, fill_pits, fill_depressions, resolve_flats, flowdir, accumulation, snap_to_mask, catchment, output as GeoJSON.

## Resampling
Resample NetCDF to target resolution using xarray .interp(). Save all outputs to Data/processed/spatial/.
