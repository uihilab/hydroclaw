---
name: balance.elasticity
description: Precipitation elasticity of streamflow (Land hydrology).
---

# Precipitation elasticity of streamflow

`balance.elasticity` · Land hydrology · Catchment water balance, Budyko analysis and elasticity. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<annual,$s>[precipitation,runoff]`
- Out `file`: `table<static,$s>[runoff]:parameters`

## Methods

### Nonparametric precipitation elasticity of streamflow (`elas.nonparametric`)
Elasticity is the median over years of ((Q_t - mean Q)/(P_t - mean P)) times (mean P / mean Q) using annual (water-year) totals.
- References: Sankarasubramanian2001 (Sankarasubramanian, A., Vogel, R. M., & Limbrunner, J. F. (2001). Climate elasticity of streamflow in the United States. Water Resources Research, 37(6), 1771–1781.)
- Implementations: `python:numpy.median`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 20 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: `balance.catchment` (Catchment water balance)
- Shared transforms that can prepare its input: `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 21 analyses that take any series.
