---
name: groundwater.hydrograph_model
description: Groundwater hydrograph model (head response to precipitation and evaporation) (Land hydrology).
---

# Groundwater hydrograph model (head response to precipitation and evaporation)

`groundwater.hydrograph_model` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[groundwater_level]`
- In `stresses`: `series<daily,*>[precipitation,reference_evapotranspiration]`
- Out `file`: `series<daily,$s>[groundwater_level]:simulated`
- Out `parameters`: `model<static,$s>[groundwater_level]:parameters`
- Out `metrics`: `table<static,$s>[groundwater_level]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `response_function` | string (exponential, gamma, hantush) | `"gamma"` |  |
| `noise_model` | boolean | `true` |  |
| `tmin` | string |  |  |
| `tmax` | string |  |  |

## Methods

### Transfer-function noise model (Pastas) (`gw.pastas_tfn`)
Model heads as a base level plus the convolution of a recharge stress (precipitation minus f times evaporation) with a parametric impulse response (gamma, exponential or Hantush), with an AR(1) noise model on the residuals; estimate parameters by least squares and report explained variance.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- References: Collenteur2019 (Collenteur, R. A., Bakker, M., Caljé, R., Klop, S. A., & Schaars, F. (2019). Pastas: Open source software for the analysis of groundwater time series. Groundwater, 57(6), 877–885.); VonAsmuth2002 (von Asmuth, J. R., Bierkens, M. F. P., & Maas, K. (2002). Transfer function-noise modeling in continuous time using predefined impulse response functions. Water Resources Research, 38(12), 1287.)
- Implementations: `python:pastas.Model`
- Validation sources: package_tests: Pastas example notebooks and test suite
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`

## Where its data come from and go
- Fed by: dataset `agrimet`, dataset `open-meteo-archive`, dataset `usgs-nwis-groundwater-daily`, dataset `usgs-nwis-groundwater-field`, dataset `usgs-groundwater-field-area`, dataset `usgs-groundwater-daily-area`, dataset `ca-dwr-periodic-gwl`, dataset `ca-dwr-periodic-gwl-area`, dataset `usgs-ngwmn-levels`, `groundwater.sgi` (Standardized Groundwater Index (SGI)), `groundwater.barometric_efficiency` (Barometric efficiency and barometric-response correction of water levels)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `groundwater.recharge` (Groundwater recharge from water levels), `groundwater.signatures` (Groundwater hydrograph signatures (Heudorfer et al. index set)), `groundwater.level_statistics` (Annual groundwater-level statistics and the percentile of the latest reading)
- Also accepted by 68 analyses that take any series.
