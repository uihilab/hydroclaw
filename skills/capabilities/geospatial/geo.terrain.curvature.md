---
name: geo.terrain.curvature
description: Terrain curvature (total, profile and plan) (Geospatial).
---

# Terrain curvature (total, profile and plan)

`geo.terrain.curvature` · Geospatial · Terrain attributes (HAND, slope, curvature, wetness index). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- Out `path`: `grid<static,grid>[curvature]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `kind` | string (total, profile, plan) | `"total"` |  |

## Methods

### Zevenbergen-Thorne curvature (`geo.curvature.zevenbergen_thorne`)
Fit a partial quartic surface to the 3 x 3 neighbourhood and compute total, profile (along slope) and plan (across slope) curvature from its second derivatives.
- References: ZevenbergenThorne1987 (Zevenbergen, L. W., & Thorne, C. R. (1987). Quantitative analysis of land surface topography. Earth Surface Processes and Landforms, 12(1), 47-56.)
- Implementations: `python:richdem.TerrainAttribute`, `python:whitebox.WhiteboxTools.profile_curvature`, `python:whitebox.WhiteboxTools.plan_curvature`, `python:xrspatial.curvature`
- Validation sources: cross_implementation: richdem versus WhiteboxTools curvature
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 32 analyses that take any series.
