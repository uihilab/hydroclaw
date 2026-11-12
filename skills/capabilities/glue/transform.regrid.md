---
name: transform.regrid
description: Regrid to a target grid (bilinear, conservative, nearest) (Connectivity).
---

# Regrid to a target grid (bilinear, conservative, nearest)

`transform.regrid` · Connectivity · Grid to point, grid to area, regridding, zonal statistics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `target`: `grid<*,grid>[] (optional)`
- Out `path`: `grid<$t,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (bilinear, conservative, nearest) | `"conservative"` |  |
| `resolution` | number |  |  |

## Methods
Use `method: conservative` for fluxes (precipitation, ET), which preserves area totals, and `bilinear` for smooth state fields (temperature, humidity).

### Regridding (ESMF) (`regrid.xesmf`)
Compute ESMF remapping weights from source to target grid (conservative, bilinear or nearest) and apply them.
- Implementations: `python:xesmf.Regridder`, `python:xarray_regrid.Regridder`
- Validation sources: cross_implementation: xesmf versus xarray-regrid conservative
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Checks
- Grids compared cell by cell share one target grid: regrid the finer product to the coarser one.

## Reporting
- Regridding method and target grid.

## Pitfalls
- Bilinear regridding of precipitation smooths extremes and does not conserve totals.
