---
name: geo.reproject.raster
description: Reproject (warp) a raster to another coordinate reference system (Geospatial).
---

# Reproject (warp) a raster to another coordinate reference system

`geo.reproject.raster` · Geospatial · Reprojection, mosaicking and clipping. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- Out `path`: `grid<$t,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `crs` | string |  |  |
| `resolution` | number |  |  |
| `resampling` | string (nearest, bilinear, cubic, average, mode) | `"nearest"` |  |

## Methods

### GDAL warp reprojection (`geo.reproject.warp`)
Transform the raster's grid to the target CRS with PROJ, choose the output resolution and extent, and resample values (nearest for categorical data such as land cover, bilinear or average for continuous data).
- References: Snyder1987 (Snyder, J. P. (1987). Map projections: A working manual. U.S. Geological Survey Professional Paper 1395.)
- Implementations: `python:rioxarray.raster_array.RasterArray.reproject`, `python:rasterio.warp.reproject`, `r:terra::project`
- Validation sources: cross_implementation: rioxarray versus terra::project (both GDAL warp)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
