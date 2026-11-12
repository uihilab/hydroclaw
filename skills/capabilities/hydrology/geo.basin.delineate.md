---
name: geo.basin.delineate
description: Upstream basin polygon of a gage or outlet, with drainage area (Land hydrology).
---

# Upstream basin polygon of a gage or outlet, with drainage area

`geo.basin.delineate` · Land hydrology · Basin delineation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `geometry<static,region>[]`
- Out `attributes`: `table<static,point>[drainage_area]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |
| `lat` | number |  |  |
| `lon` | number |  |  |
| `snap_distance_m` | number | `500` |  |

## Methods

### Upstream basin from the NLDI (NHDPlus V2 catchments) (`basin.nldi`)
Index the gage (or point) to an NHDPlus flowline through the NLDI, aggregate all upstream catchments into one polygon (split at the gage when requested) and compute its area on an equal-area projection.
- References: USGS_NLDI (U.S. Geological Survey. (n.d.). Hydro Network-Linked Data Index (NLDI). USGS Water Data for the Nation blog.); Chegini2021 (Chegini, T., Li, H.-Y., & Leung, L. R. (2021). HyRiver: Hydroclimate data retriever. Journal of Open Source Software, 6(66), 3175.)
- Implementations: `python:pynhd.NLDI.get_basins`, `r:nhdplusTools::get_nldi_basin`
- Validation sources: published: USGS published drainage area of the gage (monitoring-location record)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Checks
- Compare the delineated drainage area with the NWIS value (`fetch.site.metadata`); a difference above about 10% usually means the outlet snapped to the wrong flowline.

## Reporting
- Outlet coordinates, drainage area, and its difference from the NWIS value.

## Datasets

### NHDPlus V2 upstream basins through the NLDI (`nldi-nhdplus-basins`)
U.S. Geological Survey. Conterminous United States, static. Cite USGS_NLDI.

## Where its data come from and go
- Feeds: `streamflow.signatures` (Hydrologic signatures (CAMELS / TOSSH sets) per gage), `events.rainfall_runoff` (Rainfall-runoff event separation and event runoff coefficients), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `balance.catchment` (Catchment water balance), `groundwater.storage_change` (Groundwater storage change from mapped head change and storage coefficient), `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.landcover.change` (Land-cover transition matrix between two dates), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon), `waterquality.yield` (Constituent yields: annual loads per unit drainage area), `transform.domain_mean` (Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)), `geo.zonal_stats` (Zonal statistics of a raster over polygons)
- Also accepted by 22 analyses that take any series.
