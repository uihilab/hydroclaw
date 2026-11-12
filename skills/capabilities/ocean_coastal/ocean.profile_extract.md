---
name: ocean.profile_extract
description: Vertical profiles from a 3-D gridded ocean field at points (Physical oceanography, coastal hydrodynamics and sea level).
---

# Vertical profiles from a 3-D gridded ocean field at points

`ocean.profile_extract` · Physical oceanography, coastal hydrodynamics and sea level · Vertical profiles: mixed layer, heat content, steric height. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `points`: `geometry<static,stations>[] (optional)`
- Out `file`: `profile<$t,stations>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `lat` | number |  |  |
| `lon` | number |  |  |
| `method` | string (nearest, linear) | `"nearest"` |  |

## Methods

### Nearest or interpolated water-column profile (`profile_extract.xarray`)
For each point, select the nearest grid column (or interpolate horizontally) and keep all depth levels with valid values.
- Implementations: `python:xarray.Dataset.sel`, `python:xarray.Dataset.interp`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 21 analyses that take any series.
