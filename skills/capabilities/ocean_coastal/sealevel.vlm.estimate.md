---
name: sealevel.vlm.estimate
description: Vertical land motion at a tide gauge (Physical oceanography, coastal hydrodynamics and sea level).
---

# Vertical land motion at a tide gauge

`sealevel.vlm.estimate` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,$s>[sea_level]`
- In `altimetry`: `series<monthly,*>[sea_surface_height_anomaly] (optional)`
- In `gnss`: `table<static,*>[vertical_land_motion] (optional)`
- Out `file`: `table<static,$s>[vertical_land_motion]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `radius_km` | number | `20` |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### Vertical land motion from tide gauge minus altimetry (`vlm.tg_minus_altimetry`)
Use when: No GNSS station within the radius; uses altimetry since 1993.

Extract monthly altimetric sea-level anomalies near the gauge; difference them from the gauge's monthly means over the common period; the linear trend of the difference (with AR(1) errors) is the negative of the land-motion rate.
- Assumes At least 20 values: checked by `qaqc.completeness`
- References: WoppelmannMarcos2016 (Wöppelmann, G., & Marcos, M. (2016). Vertical land motion as a key to understanding sea level change and variability. Reviews of Geophysics, 54(1), 64–92.)
- Implementations: `python:statsmodels.regression.linear_model.GLSAR`
- Validation sources: cross_implementation: Comparison with nearby GNSS MIDAS vertical velocities
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Vertical land motion from nearby GNSS (MIDAS velocities) (`vlm.gnss_midas`)
Use when: A GNSS station lies within the search radius of the gauge.

Select GNSS stations within the search radius of the gauge with at least several years of data; take the MIDAS vertical velocity of the nearest station (or the inverse-variance weighted mean of those found) and its uncertainty.
- References: Blewitt2016 (Blewitt, G., Kreemer, C., Hammond, W. C., & Gazeaux, J. (2016). MIDAS robust trend estimator for accurate GPS station velocities without step detection. Journal of Geophysical Research: Solid Earth, 121(3), 2054–2068.); Blewitt2018 (Blewitt, G., Hammond, W. C., & Kreemer, C. (2018). Harnessing the GPS data explosion for interdisciplinary science. Eos, 99.)
- Implementations: `python:sklearn.neighbors.BallTree`
- Validation sources: published: Nevada Geodetic Laboratory MIDAS velocity tables
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 20 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `noaa-coops-msl-monthly`, dataset `psmsl-rlr-monthly`, dataset `ngl-gnss-midas-velocities`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `sealevel.vlm.adjust` (Convert a relative sea-level trend to a geocentric (absolute) trend with vertical land motion)
- Also accepted by 21 analyses that take any series.
