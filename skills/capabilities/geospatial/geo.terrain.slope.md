---
name: geo.terrain.slope
description: Slope and aspect from a DEM (Geospatial).
---

# Slope and aspect from a DEM

`geo.terrain.slope` · Geospatial · Terrain attributes (HAND, slope, curvature, wetness index). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- Out `path`: `grid<static,grid>[slope,aspect]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `units` | string (degrees, percent, radians) | `"degrees"` |  |

## Methods

### Horn third-order finite-difference slope and aspect (`geo.slope.horn`)
Estimate the east-west and north-south elevation gradients from the 3 x 3 neighbourhood with weights 1-2-1 (Horn); slope is the arctangent of the gradient magnitude and aspect its direction clockwise from north.
- References: Horn1981 (Horn, B. K. P. (1981). Hill shading and the reflectance map. Proceedings of the IEEE, 69(1), 14-47.)
- Implementations: `python:richdem.TerrainAttribute`, `python:xrspatial.slope`, `python:xrspatial.aspect`, `r:terra::terrain`
- Validation sources: cross_implementation: richdem versus xarray-spatial versus terra (all Horn)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `geo.terrain.twi` (Topographic wetness index)
- Also accepted by 32 analyses that take any series.
