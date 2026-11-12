---
name: geo.reproject.vector
description: Reproject vector geometries to another coordinate reference system (Geospatial).
---

# Reproject vector geometries to another coordinate reference system

`geo.reproject.vector` · Geospatial · Reprojection, mosaicking and clipping. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `geometry<static,$s>[]`
- Out `file`: `geometry<static,$s>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `crs` | string |  |  |

## Methods

### PROJ coordinate transformation of geometries (`geo.reproject.proj`)
Transform every vertex from the source to the target CRS with PROJ, using the best available datum transformation.
- References: Snyder1987 (Snyder, J. P. (1987). Map projections: A working manual. U.S. Geological Survey Professional Paper 1395.)
- Implementations: `python:geopandas.GeoDataFrame.to_crs`, `r:sf::st_transform`
- Validation sources: cross_implementation: geopandas versus sf (both PROJ)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector)), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Feeds: `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon)
- Also accepted by 20 analyses that take any series.
