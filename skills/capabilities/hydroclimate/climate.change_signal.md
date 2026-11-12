---
name: climate.change_signal
description: Climate-change signal of an ensemble (change factors per model, ensemble statistics and model agreement) (Hydroclimatology and land–atmosphere).
---

# Climate-change signal of an ensemble (change factors per model, ensemble statistics and model agreement)

`climate.change_signal` · Hydroclimatology and land–atmosphere · Bias adjustment, statistical downscaling and climate-change signals from model ensembles. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]:simulated`
- In `hist`: `$k<*,$s>[$v]:simulated`
- Out `file`: `$k<static,$s>[$v]:anomaly`
- Out `agreement`: `$k<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `kind` | string (difference, relative) | `"difference"` |  |
| `ref_period` | string | `"1995-2014"` |  |
| `future_period` | string | `"2041-2060"` |  |
| `agreement_threshold` | number | `0.8` |  |

## Methods

### Ensemble change factors with sign agreement (`change.delta_agreement`)
For each model compute the change between future and reference period means (difference, or percent for precipitation); report the ensemble median and percentiles; mark changes where at least the agreement threshold (80 %) of models share the sign of the median.
- References: Tebaldi2011 (Tebaldi, C., Arblaster, J. M., & Knutti, R. (2011). Mapping model agreement on future climate projections. Geophysical Research Letters, 38(23), L23701.); Gutierrez2021atlas (Gutiérrez, J. M., Jones, R. G., Narisma, G. T., Alves, L. M., Amjad, M., Gorodetskaya, I. V., et al. (2021). Atlas. In Climate Change 2021: The Physical Science Basis. Contribution of Working Group I to the Sixth Assessment Report of the Intergovernmental Panel on Climate Change (pp. 1927–2058). Cambridge University Press.)
- Implementations: `python:xclim.ensembles.robustness_fractions`, `python:xclim.ensembles.ensemble_percentiles`
- Validation sources: package_tests: xclim ensemble robustness tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### IPCC AR6 advanced robustness categories (`change.ar6_advanced`)
For each model compare the change with internal variability (threshold √2 · 1.645 · σ of 20-year means from detrended annual values); a change is robust when at least 66 % of models exceed the threshold and at least 80 % of those agree on sign, conflicting when 66 % exceed it but agreement is lower, and no change when fewer than 66 % exceed it.
- Assumes At least 20 values: checked by `qaqc.completeness`
- References: Gutierrez2021atlas (Gutiérrez, J. M., Jones, R. G., Narisma, G. T., Alves, L. M., Amjad, M., Gorodetskaya, I. V., et al. (2021). Atlas. In Climate Change 2021: The Physical Science Basis. Contribution of Working Group I to the Sixth Assessment Report of the Intergovernmental Panel on Climate Change (pp. 1927–2058). Cambridge University Press.)
- Implementations: `python:xclim.ensembles.robustness_categories`
- Validation sources: published: IPCC AR6 WGI Interactive Atlas robustness hatching
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 20 values: checked by `qaqc.completeness`
