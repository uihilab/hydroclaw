---
name: sealevel.scenarios.local
description: Local sea-level rise scenario trajectories at a site (Physical oceanography, coastal hydrodynamics and sea level).
---

# Local sea-level rise scenario trajectories at a site

`sealevel.scenarios.local` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<static,stations>[sea_level]:prediction`
- In `observed`: `series<monthly,point>[sea_level] (optional)`
- Out `file`: `series<annual,point>[sea_level]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `scenario` | string (Low, Intermediate-Low, Intermediate, Intermediate-High, High) | `"Intermediate"` |  |
| `quantile` | string (17, 50, 83) | `"50"` |  |
| `end_year` | integer | `2100` |  |

## Methods

### Interagency 2022 sea-level rise scenarios at a site (`scenarios.sweet2022`)
Use when: Interagency scenarios at a gauge.

Select the scenario values at the nearest tide gauge (or the nearest 1-degree grid cell) for the chosen scenario and quantile; interpolate the decadal values to annual values relative to the report's year-2000 baseline; optionally shift to present-day observed mean sea level.
- References: Sweet2022 (Sweet, W. V., Hamlington, B. D., Kopp, R. E., Weaver, C. P., Barnard, P. L., Bekaert, D., et al. (2022). Global and regional sea level rise scenarios for the United States: Updated mean projections and extreme water level probabilities along U.S. coastlines (NOAA Technical Report NOS 01). NOAA National Ocean Service.)
- Implementations: `python:numpy.interp`
- Validation sources: published: Interagency 2022 Sea Level Rise Technical Report scenario tables
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Observation-based extrapolation of sea-level change (`scenarios.observation_extrapolation`)
Use when: Observation-based path to 2050.

Fit a quadratic to the observed annual mean sea level over 1970-2020 and extrapolate the fitted trajectory to 2050, with uncertainty from the fit, as in the 2022 Interagency report.
- References: Sweet2022 (Sweet, W. V., Hamlington, B. D., Kopp, R. E., Weaver, C. P., Barnard, P. L., Bekaert, D., et al. (2022). Global and regional sea level rise scenarios for the United States: Updated mean projections and extreme water level probabilities along U.S. coastlines (NOAA Technical Report NOS 01). NOAA National Ocean Service.)
- Implementations: `python:numpy.polyfit`, `r:stats::lm`
- Validation sources: published: Interagency 2022 report observation-based extrapolations at tide gauges
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Scenario name, quantile, baseline (year 2000) and any offset to observed mean sea level.

## Where its data come from and go
- Fed by: dataset `noaa-coops-msl-monthly`, dataset `psmsl-rlr-monthly`, dataset `noaa-slr-scenarios-2022`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Feeds: `sealevel.inverse_barometer` (Inverse-barometer correction of sea level)
- Also accepted by 63 analyses that take any series.
