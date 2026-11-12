---
name: rating.curve.fit
description: Fit a stage-discharge rating curve to field measurements (Land hydrology).
---

# Fit a stage-discharge rating curve to field measurements

`rating.curve.fit` · Land hydrology · Stage-discharge rating curves. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[stage,discharge]`
- Out `file`: `model<static,$s>[stage,discharge]:parameters`
- Out `curve`: `table<static,$s>[stage,discharge]:interval`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `segments` | integer | `1` |  |
| `h0` | number |  | Stage of zero flow when known |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### Power-law rating Q = a (h - h0)^b by nonlinear least squares (`rc.power_law`)
Fit Q = a(h - h0)^b to the paired measurements by nonlinear least squares on log Q (h0 fixed when known, else estimated); with segments > 1, fit separate controls with continuity at the breakpoints; report parameter standard errors and residual bands.
- Assumes The stage-discharge relation is stable over the measurement period (no shifts from scour, fill or vegetation): checked by `changepoint.single`, `trend.monotonic`
- References: Rantz1982 (Rantz, S. E., et al. (1982). Measurement and computation of streamflow (Vols. 1–2). U.S. Geological Survey Water-Supply Paper 2175.)
- Implementations: `python:scipy.optimize.curve_fit`, `r:stats::nls`
- Validation sources: published: USGS published rating tables for the gage
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Bayesian generalized power-law rating curve (`rc.bayesian_gplm`)
Fit Q = a(h - c)^(f(h)) with a stage-varying exponent and stage-varying error variance in a Bayesian hierarchical model by MCMC; report the posterior median curve and 95 % predictive intervals.
- Assumes The stage-discharge relation is stable over the measurement period (no shifts from scour, fill or vegetation): checked by `changepoint.single`, `trend.monotonic`
- References: Hrafnkelsson2022 (Hrafnkelsson, B., Sigurdarson, H., Rögnvaldsson, S., Jansson, A. Ö., Vias, R. D., & Gardarsson, S. M. (2022). Generalization of the power-law rating curve using hydrodynamic theory and Bayesian hierarchical modeling. Environmetrics, 33(2), e2711.)
- Implementations: `r:bdrc::gplm`, `r:bdrc::plm0`
- Validation sources: package_tests: bdrc examples on the krokfors data set
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Bayesian rating curve with hydraulic priors (BaRatin) (`rc.bam`)
Specify hydraulic controls (section and channel) with priors on their coefficients from hydraulic knowledge; combine with gaugings and their uncertainties in a Bayesian model solved by MCMC; report the maximum-posterior curve and uncertainty bands.
- Assumes The stage-discharge relation is stable over the measurement period (no shifts from scour, fill or vegetation): checked by `changepoint.single`, `trend.monotonic`
- References: LeCoz2014 (Le Coz, J., Renard, B., Bonnifait, L., Branger, F., & Le Boursicaud, R. (2014). Combining hydraulic knowledge and uncertain gaugings in the estimation of hydrometric rating curves: A Bayesian approach. Journal of Hydrology, 509, 573–587.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- The stage-discharge relation is stable over the measurement period (no shifts from scour, fill or vegetation): checked by `changepoint.single`, `trend.monotonic`

## Where its data come from and go
- Fed by: dataset `usgs-nwis-field-measurements`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `rating.curve.apply` (Discharge from stage through a rating curve)
- Also accepted by 22 analyses that take any series.
