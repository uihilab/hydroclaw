---
name: transform.point_extract
description: Values of a grid at points (nearest cell or bilinear) (Connectivity).
---

# Values of a grid at points (nearest cell or bilinear)

`transform.point_extract` · Connectivity · Grid to point, grid to area, regridding, zonal statistics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `points`: `geometry<static,stations>[]`
- Out `file`: `series<$t,stations>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (nearest, bilinear) | `"nearest"` |  |

## Methods

### Nearest or bilinear extraction at points (`point_extract.xarray`)
For each point, take the nearest grid cell (or bilinear interpolation of the four surrounding cells).
- Implementations: `python:xarray.Dataset.sel`, `python:xarray.Dataset.interp`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Pitfalls
- Point extraction compares a grid-cell average with a point; nearest-cell values at gauges carry a scale mismatch.

## Where its data come from and go
- Fed by: dataset `study-scope`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 68 analyses that take any series.
