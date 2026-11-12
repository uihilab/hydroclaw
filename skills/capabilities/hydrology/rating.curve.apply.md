---
name: rating.curve.apply
description: Discharge from stage through a rating curve (Land hydrology).
---

# Discharge from stage through a rating curve

`rating.curve.apply` · Land hydrology · Stage-discharge rating curves. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[stage]`
- In `model`: `model<static,$s>[stage,discharge]:parameters`
- Out `file`: `series<$t,$s>[discharge]:prediction`

## Methods

### Evaluate a fitted rating at observed stages (`rc.apply`)
Evaluate the fitted rating at each stage value; stages below the zero-flow stage give zero; stages beyond the measured range are flagged as extrapolated.
- References: Rantz1982 (Rantz, S. E., et al. (1982). Measurement and computation of streamflow (Vols. 1–2). U.S. Geological Survey Water-Supply Paper 2175.)
- Implementations: `r:stats::predict`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `usgs-nwis-daily-stage`, dataset `usgs-nwis-field-measurements`, `rating.curve.fit` (Fit a stage-discharge rating curve to field measurements)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `routing.channel` (Channel flood routing of an inflow hydrograph), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Also accepted by 62 analyses that take any series.
