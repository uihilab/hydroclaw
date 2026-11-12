---
name: tide.skew_surge
description: Skew surge per tidal cycle (Physical oceanography, coastal hydrodynamics and sea level).
---

# Skew surge per tidal cycle

`tide.skew_surge` · Physical oceanography, coastal hydrodynamics and sea level · Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<hourly,$s>[sea_level]`
- In `prediction`: `series<hourly,$s>[sea_level]:prediction`
- Out `file`: `series<event,$s>[skew_surge,tidal_prediction]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `window_hours` | number | `6` | Search window around each predicted high water |

## Methods

### Skew surge per tidal cycle (`skew_surge.williams2016`)
Find each predicted high water; take the maximum observed level within the same tidal cycle (within the search window); skew surge is observed maximum minus predicted high water, recorded with the predicted high water.
- References: Williams2016 (Williams, J., Horsburgh, K. J., Williams, J. A., & Proctor, R. N. F. (2016). Tide and skew surge independence: New insights for flood risk. Geophysical Research Letters, 43(12), 6410–6417.); PughWoodworth2014 (Pugh, D., & Woodworth, P. (2014). Sea-level science: Understanding tides, surges, tsunamis and mean sea-level changes. Cambridge University Press.)
- Implementations: `python:hatyan.calc_HWLW`
- Runs: library script `python/skew_surge.williams2016.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

## Where its data come from and go
- Fed by: dataset `noaa-coops-water-level-hourly`, dataset `noaa-coops-predictions`, dataset `uhslc-fast-delivery-hourly`, dataset `uhslc-research-quality-hourly`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `tide.surge_dependence` (Tide-surge interaction test (dependence of skew surge on predicted high water)), `sealevel.extremes.joint_tide_surge` (Extreme sea levels by joint probability of tide and surge)
- Also accepted by 62 analyses that take any series.
