---
name: metabolism.stream
description: Daily stream metabolism (GPP, ER, K600) from diel dissolved oxygen (Water quality).
---

# Daily stream metabolism (GPP, ER, K600) from diel dissolved oxygen

`metabolism.stream` · Water quality · Stream metabolism and dissolved-oxygen saturation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<subdaily,$s>[dissolved_oxygen,water_temperature]`
- In `light`: `series<subdaily,$s>[photosynthetically_active_radiation] (optional)`
- In `flow`: `series<subdaily,$s>[discharge] (optional)`
- In `pressure`: `series<subdaily,$s>[air_pressure] (optional)`
- Out `file`: `series<daily,$s>[gross_primary_production,ecosystem_respiration,reaeration_rate_k600]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `latitude` | number |  |  |
| `longitude` | number |  |  |
| `mean_depth_m` | number |  | Used when discharge is not given |
| `model` | string (mle, bayes, night) | `"mle"` |  |

## Methods

### Single-station metabolism by maximum likelihood (streamMetabolizer) (`wq.metab.mle`)
For each solar day, fit a one-station oxygen mass balance (GPP proportional to light, constant ER, gas exchange K600 times saturation deficit) to the diel dissolved-oxygen series by maximum likelihood, with DO saturation from temperature and pressure and depth from discharge or a fixed value.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Odum1956 (Odum, H. T. (1956). Primary production in flowing waters. Limnology and Oceanography, 1(2), 102-117.); Appling2018equifinality (Appling, A. P., Hall, R. O., Jr., Yackulic, C. B., & Arroita, M. (2018). Overcoming equifinality: Leveraging long time series for stream metabolism estimation. Journal of Geophysical Research: Biogeosciences, 123(2), 624-645.)
- Implementations: `r:streamMetabolizer::metab`
- Validation sources: published: Powell Center daily metabolism estimates for 356 U.S. rivers (Appling et al. 2018); streamMetabolizer installs from the DOI-USGS GitHub repository, not CRAN
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Hierarchical Bayesian metabolism with K600 pooled on discharge (`wq.metab.bayes`)
Use when: MLE shows K600–ER equifinality; K600 is pooled on discharge.

Fit daily GPP, ER and K600 jointly in a Bayesian state-space model (process and observation error) in which daily K600 is partially pooled toward a function of daily mean discharge, constraining the K600-ER equifinality.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Appling2018equifinality (Appling, A. P., Hall, R. O., Jr., Yackulic, C. B., & Arroita, M. (2018). Overcoming equifinality: Leveraging long time series for stream metabolism estimation. Journal of Geophysical Research: Biogeosciences, 123(2), 624-645.); Appling2018metab (Appling, A. P., Read, J. S., Winslow, L. A., Arroita, M., Bernhardt, E. S., Griffiths, N. A., Hall, R. O., Jr., Harvey, J. W., Heffernan, J. B., Stanley, E. H., Stets, E. G., & Yackulic, C. B. (2018). The metabolic regimes of 356 rivers in the United States. Scientific Data, 5, 180292.)
- Implementations: `r:streamMetabolizer::metab`
- Validation sources: published: Powell Center daily metabolism estimates (Appling et al. 2018)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Night-time regression for reaeration (`wq.metab.night_regression`)
During darkness (no photosynthesis), regress the rate of change of dissolved oxygen on the saturation deficit; the slope is the reaeration coefficient (converted to K600) and the intercept gives respiration.
- References: Odum1956 (Odum, H. T. (1956). Primary production in flowing waters. Limnology and Oceanography, 1(2), 102-117.)
- Implementations: `r:streamMetabolizer::metab`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Daily GPP and ER (g O2 m-2 d-1), K600, model and depth source.

## Where its data come from and go
- Fed by: dataset `usgs-continuous-wq`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 64 analyses that take any series.
