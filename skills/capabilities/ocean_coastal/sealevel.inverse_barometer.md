---
name: sealevel.inverse_barometer
description: Inverse-barometer correction of sea level (Physical oceanography, coastal hydrodynamics and sea level).
---

# Inverse-barometer correction of sea level

`sealevel.inverse_barometer` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[sea_level]`
- In `pressure`: `series<$t,*>[sea_level_pressure]`
- Out `file`: `series<$t,$s>[sea_level]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `reference_pressure_hpa` | number |  | Mean ocean pressure; record mean when omitted |

## Methods

### Static inverse-barometer correction (`ib.static`)
Compute the inverse-barometer height as minus the pressure anomaly (relative to mean ocean pressure) divided by seawater density times gravity, about 1 cm per hPa; subtract it from sea level.
- References: WunschStammer1997 (Wunsch, C., & Stammer, D. (1997). Atmospheric loading and the oceanic "inverted barometer" effect. Reviews of Geophysics, 35(1), 79–107.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Regression-based barometric correction (`ib.regression`)
Regress sea level (detided, or monthly means) on local sea-level pressure; remove the fitted barometric response and report the fitted coefficient against the -1 cm/hPa static value.
- References: PughWoodworth2014 (Pugh, D., & Woodworth, P. (2014). Sea-level science: Understanding tides, surges, tsunamis and mean sea-level changes. Cambridge University Press.)
- Implementations: `python:statsmodels.regression.linear_model.OLS`, `r:stats::lm`
- Validation sources: cross_implementation: statsmodels OLS versus R stats::lm
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `meteostat-daily`, dataset `noaa-coops-water-level-hourly`, dataset `noaa-coops-msl-monthly`, dataset `noaa-coops-predictions`, dataset `psmsl-rlr-monthly`, dataset `psmsl-rlr-annual`, dataset `uhslc-fast-delivery-hourly`, dataset `uhslc-research-quality-hourly`, dataset `ndbc-stdmet`, `tide.prediction` (Astronomical tide prediction from harmonic constituents), `sealevel.scenarios.local` (Local sea-level rise scenario trajectories at a site)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 62 analyses that take any series.
