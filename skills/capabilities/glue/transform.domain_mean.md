---
name: transform.domain_mean
description: Area-weighted mean of a grid over a domain (polygon, bbox or whole grid) (Connectivity).
---

# Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)

`transform.domain_mean` · Connectivity · Grid to point, grid to area, regridding, zonal statistics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `geometry`: `geometry<static,region>[] (optional)`
- Out `file`: `series<$t,region>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `weights` | string (coslat, cell_area, fractional_overlap) | `"coslat"` |  |

## Methods
Use `weights: coslat` for lat/lon grids, `cell_area` for projected grids, and `fractional_overlap` for small basins.

### Area-weighted domain mean (`domain_mean.coslat`)
Mask cells outside the domain; average the remaining cells with cos(latitude) weights (or exact cell areas, or fractional overlap with the polygon).
- Implementations: `python:xarray.DataArray.weighted`, `python:xagg.pixel_overlaps`
- Validation sources: cross_implementation: coslat weighting versus xagg fractional overlap
- Runs: through `hydro-dataset-aggregate` (no separate library entry)

Skills that run this capability: `hydro-dataset-aggregate`.

## Checks
- Count the grid cells inside each domain; with fewer than about 10 cells, use `fractional_overlap` weights.

## Reporting
- Weights and the grid-cell count per domain.

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 62 analyses that take any series.
