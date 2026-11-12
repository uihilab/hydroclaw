---
name: waterquality.loads.diagnostics
description: Load-model diagnostics: flux bias statistic and residual summaries (Water quality).
---

# Load-model diagnostics: flux bias statistic and residual summaries

`waterquality.loads.diagnostics` · Water quality · Censored-data statistics and load-model diagnostics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Methods

### WRTDS flux bias statistic and residual diagnostics (`wq.diag.flux_bias`)
Compare the sum of estimated fluxes on sampled days with the sum of observed fluxes; the flux bias statistic is their normalized difference (values beyond about 0.1 in magnitude indicate a biased model); also report residuals against time, discharge and season.
- References: HirschDeCicco2015 ()
- Implementations: `r:EGRET::fluxBiasMulti`, `r:EGRET::fluxBiasStat`
- Validation sources: published: EGRET user guide diagnostics for the Choptank example
- Runs: library script `r/wq.wrtds.R`, tested: Potomac nitrate: flux bias -0.013

## Assumptions and their checks
- At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 21 analyses that take any series.
