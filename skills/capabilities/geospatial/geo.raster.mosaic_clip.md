---
name: geo.raster.mosaic_clip
description: Mosaic raster tiles and clip to a polygon (Geospatial).
---

# Mosaic raster tiles and clip to a polygon

`geo.raster.mosaic_clip` · Geospatial · Reprojection, mosaicking and clipping. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `geometry`: `geometry<static,*>[] (optional)`
- Out `path`: `grid<$t,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `all_touched` | boolean | `false` |  |

## Methods

### Mosaic tiles and clip to a polygon (`geo.mosaic_clip.gdal`)
Merge tiles onto one grid (first valid value wins in overlaps), then set cells outside the polygon to missing and crop to its bounds.
- Implementations: `python:rioxarray.merge.merge_arrays`, `python:rioxarray.raster_array.RasterArray.clip`, `r:terra::mosaic`, `r:terra::mask`
- Validation sources: cross_implementation: rioxarray versus terra
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Pitfalls
- Longitudes in 0–360 and descending latitude axes break bbox clipping; normalise them before clipping.
- Cell-centre masks drop cells that straddle the boundary; `all_touched: true` includes them and biases small basins the other way.

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 31 analyses that take any series.
