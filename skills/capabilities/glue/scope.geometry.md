---
name: scope.geometry
description: Study sites and area from the confirmed scope (set_scope) as geometry (Connectivity).
---

# Study sites and area from the confirmed scope (set_scope) as geometry

`scope.geometry` · Connectivity · The study scope (sites, area) as typed geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `sites`: `geometry<static,stations>[]`
- Out `area`: `geometry<static,region>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `sites` | string[] |  |  |
| `bbox` | number[] |  |  |

## Methods

### Scope sites and bounding box to GeoJSON (`scope.geometry.geopandas`)
Write the scope's site coordinates as points and its bounding box or polygon as an area, in WGS84.
- Implementations: `python:geopandas.points_from_xy`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### Study scope (sites and area) (`study-scope`)
HydroClaw. as set in the study scope, static.

## Where its data come from and go
- Feeds: `transform.domain_mean` (Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)), `transform.point_extract` (Values of a grid at points (nearest cell or bilinear)), `geo.zonal_stats` (Zonal statistics of a raster over polygons), `geo.basin.delineate.dem` (Watershed polygons upstream of pour points from a flow-direction grid), `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.landcover.change` (Land-cover transition matrix between two dates), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon), `groundwater.storage_change` (Groundwater storage change from mapped head change and storage coefficient), `ocean.profile_extract` (Vertical profiles from a 3-D gridded ocean field at points), `spatial.variogram` (Empirical variogram and fitted variogram model), `spatial.interpolation` (Interpolate station values to a grid (kriging, IDW, Thiessen, splines)), `spatial.autocorrelation` (Global and local spatial autocorrelation (Moran's I))
- Also accepted by 20 analyses that take any series.
