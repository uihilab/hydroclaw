---
name: waterquality.flow_normalized.uncertainty
description: Confidence bands on annual flow-normalized concentration and flux (Water quality).
---

# Confidence bands on annual flow-normalized concentration and flux

`waterquality.flow_normalized.uncertainty` · Water quality · Constituent loads, flow normalization and yields. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<instant,$s>[$v]`
- In `flow`: `series<daily,$s>[discharge]`
- Out `file`: `series<annual,$s>[$v,constituent_load]:interval`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `n_boot` | integer | `100` |  |
| `block_length` | integer | `200` | Bootstrap block length in days |
| `probs` | number[] | `[0.05,0.95]` |  |

## Methods

### Block-bootstrap confidence bands (EGRETci) (`wq.fn.ci_bootstrap`)
Resample the sample record in blocks (default 200 days) with replacement, refit WRTDS and recompute annual flow-normalized values for each replicate; take percentiles across replicates for the bands.
- References: Hirsch2015ci (Hirsch, R. M., Archfield, S. A., & De Cicco, L. A. (2015). A bootstrap method for estimating uncertainty of water quality trends. Environmental Modelling & Software, 73, 148-166.)
- Implementations: `r:EGRETci::ciCalculations`
- Validation sources: package_tests: EGRETci vignette examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least about 100 samples spread over the record and the range of discharge (EGRET minNumObs default): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-discharge`, dataset `camels-us-streamflow`, dataset `grdc-daily`, `qaqc.streamflow` (Streamflow QA/QC and gap filling), `baseflow.separation` (Baseflow separation and BFI), `model.rainfall_runoff` (Rainfall-runoff model simulation with calibration), `groundwater.stream_depletion` (Stream depletion by a pumping well (analytical solutions))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 63 analyses that take any series.
