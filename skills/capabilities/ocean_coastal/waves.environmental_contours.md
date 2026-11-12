---
name: waves.environmental_contours
description: Environmental contours of joint sea states (Hs with a period) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Environmental contours of joint sea states (Hs with a period)

`waves.environmental_contours` · Physical oceanography, coastal hydrodynamics and sea level · Wave spectra, sea-state parameters, wave climate and environmental contours. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[significant_wave_height,$v]`
- Out `file`: `table<static,$s>[significant_wave_height,$v]:return_levels`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `return_period_years` | number | `50` |  |
| `sea_state_hours` | number | `1` |  |
| `period_var` | string (wave_energy_period, wave_peak_period) | `"wave_energy_period"` |  |

## Methods

### I-FORM contour with principal-component joint model (`contour.iform_pca`)
Use when: Design sea states by I-FORM.

Rotate the (Hs, Te) sample to principal components; fit an inverse Gaussian to the first component and a conditional normal with fitted mean and spread to the second; trace the I-FORM circle of radius Φ⁻¹(1 - sea_state_hours/(return_period·8766)) and map it back.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: EckertGallup2016 (Eckert-Gallup, A. C., Sallaberry, C. J., Dallman, A. R., & Neary, V. S. (2016). Application of principal component analysis (PCA) and improved joint probability distributions to the inverse first-order reliability method (I-FORM) for predicting extreme sea states. Ocean Engineering, 112, 307–319.)
- Implementations: `python:mhkit.wave.contours.environmental_contours`
- Validation sources: package_tests: MHKiT contour tests (NDBC buoy 46022 reference contours)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### I-FORM contour with copula or kernel joint model (`contour.iform_copula`)
Use when: Design sea states by I-FORM.

Fit marginal distributions to Hs and the period, join them with a Gaussian, Gumbel, Clayton or Rosenblatt copula (or a bivariate KDE), and trace the I-FORM contour for the return period.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: EckertGallup2016 (Eckert-Gallup, A. C., Sallaberry, C. J., Dallman, A. R., & Neary, V. S. (2016). Application of principal component analysis (PCA) and improved joint probability distributions to the inverse first-order reliability method (I-FORM) for predicting extreme sea states. Ocean Engineering, 112, 307–319.); MHKiT2024 (MHKiT developers. (2024). MHKiT: Marine and Hydrokinetic Toolkit [Python package]. U.S. Department of Energy national laboratories.)
- Implementations: `python:mhkit.wave.contours.environmental_contours`
- Validation sources: package_tests: MHKiT contour tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Highest density contour (`contour.highest_density`)
Use when: Design sea states from a global joint model.

Fit a global hierarchical joint model (Hs marginal, conditional period distribution); the contour encloses the highest-density region whose probability mass outside equals the exceedance probability of the return period.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Haselsteiner2017 (Haselsteiner, A. F., Ohlendorf, J.-H., Wosniok, W., & Thoben, K.-D. (2017). Deriving environmental contours from highest density regions. Coastal Engineering, 123, 42–51.)
- Implementations: `python:virocon.HighestDensityContour`
- Validation sources: package_tests: virocon test suite
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- The chosen distribution fits the sample: checked by `stats.goodness_of_fit`

## Checks
- `sea_state_hours` matches the record step (1 h for NDBC).

## Reporting
- Contour method, return period and sea-state duration.

## Where its data come from and go
- Fed by: dataset `ndbc-stdmet`, `waves.spectral_parameters` (Sea-state parameters from wave spectra (Hm0, Tp, Te, Tm02, energy flux, direction))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 22 analyses that take any series.
