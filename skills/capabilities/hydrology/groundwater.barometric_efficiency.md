---
name: groundwater.barometric_efficiency
description: Barometric efficiency and barometric-response correction of water levels (Land hydrology).
---

# Barometric efficiency and barometric-response correction of water levels

`groundwater.barometric_efficiency` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<hourly,$s>[groundwater_level]`
- In `pressure`: `series<hourly,*>[air_pressure]`
- Out `file`: `series<hourly,$s>[groundwater_level]:corrected`
- Out `parameters`: `table<static,$s>[groundwater_level]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `max_lag_hours` | integer | `24` |  |
| `orientation` | string (head, depth) |  |  |

## Methods

### Barometric efficiency by regression of first differences (`be.ols_differences`)
Use when: Removing the pressure signal when the aquifer responds to pressure without lag.

Regress hourly changes in water level on hourly changes in barometric pressure (in metres of water); the slope is the barometric efficiency, and levels are corrected by removing BE times the pressure anomaly.
- References: RasmussenCrawford1997 (Rasmussen, T. C., & Crawford, L. A. (1997). Identifying and removing barometric pressure effects in confined and unconfined aquifers. Groundwater, 35(3), 502–511.)
- Implementations: `python:numpy.linalg.lstsq`
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

### Barometric response function by distributed-lag regression (`brf.rasmussen_crawford`)
Use when: Removing the pressure signal when the aquifer responds with a lag.

Regress water-level changes on current and lagged pressure changes; the cumulative sum of the lag coefficients is the barometric response function, whose shape indicates confined, unconfined or leaky conditions.
- References: RasmussenCrawford1997 (Rasmussen, T. C., & Crawford, L. A. (1997). Identifying and removing barometric pressure effects in confined and unconfined aquifers. Groundwater, 35(3), 502–511.)
- Implementations: `python:numpy.linalg.lstsq`
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`

## Checks
- Hourly levels and `air_pressure` with few gaps; check with `qaqc.completeness`.

## Pitfalls
- Barometric efficiency from a short or pumping-affected record is unstable; check the lag response before correcting.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation)), `groundwater.signatures` (Groundwater hydrograph signatures (Heudorfer et al. index set)), `groundwater.level_statistics` (Annual groundwater-level statistics and the percentile of the latest reading)
- Also accepted by 64 analyses that take any series.
