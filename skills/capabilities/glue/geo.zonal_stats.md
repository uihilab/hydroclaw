---
name: geo.zonal_stats
description: Zonal statistics of a raster over polygons (Connectivity).
---

# Zonal statistics of a raster over polygons

`geo.zonal_stats` · Connectivity · Grid to point, grid to area, regridding, zonal statistics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[$v]`
- In `zones`: `geometry<static,region>[]`
- Out `file`: `table<static,region>[$v]:attributes`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `stats` | string[] | `["mean"]` |  |

## Methods

### Zonal statistics (`zonal.rasterstats`)
Rasterize each polygon on the grid and compute the statistic over its cells.
- Implementations: `python:rasterstats.zonal_stats`, `r:exactextractr::exact_extract`
- Validation sources: cross_implementation: rasterstats versus exactextractr
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 22 analyses that take any series.
