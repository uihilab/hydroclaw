---
name: sealevel.vlm.adjust
description: Convert a relative sea-level trend to a geocentric (absolute) trend with vertical land motion (Physical oceanography, coastal hydrodynamics and sea level).
---

# Convert a relative sea-level trend to a geocentric (absolute) trend with vertical land motion

`sealevel.vlm.adjust` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<static,$s>[sea_level]:trend`
- In `vlm`: `table<static,*>[vertical_land_motion]`
- Out `file`: `table<static,$s>[sea_level]:trend`

## Methods

### Relative-to-geocentric trend conversion (`vlm_adjust.geocentric`)
Add the vertical land-motion rate (uplift positive) to the relative sea-level trend to obtain the geocentric trend; combine the standard errors in quadrature.
- References: WoppelmannMarcos2016 (Wöppelmann, G., & Marcos, M. (2016). Vertical land motion as a key to understanding sea level change and variability. Reviews of Geophysics, 54(1), 64–92.)
- Implementations: `python:pandas.Series.add`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- State whether a rate is relative or geocentric, with the land-motion source and its uncertainty.

## Pitfalls
- Gauge rates are relative; adding land motion gives a geocentric rate but does not remove ocean dynamic signals.

## Where its data come from and go
- Fed by: dataset `noaa-coops-sea-level-trends`, dataset `ngl-gnss-midas-velocities`, `sealevel.acceleration` (Sea-level acceleration from a quadratic fit), `sealevel.vlm.estimate` (Vertical land motion at a tide gauge)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `geo.zonal_stats`, `qaqc.completeness`, `trend.monotonic`, `trend.linear_ar`
- Feeds: `sealevel.extremes.still_water` (Extreme still-water levels from monthly extremes (exceedance probability levels))
- Also accepted by 21 analyses that take any series.
