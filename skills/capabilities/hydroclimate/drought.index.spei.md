---
name: drought.index.spei
description: Standardized Precipitation–Evapotranspiration Index (Hydroclimatology and land–atmosphere).
---

# Standardized Precipitation–Evapotranspiration Index

`drought.index.spei` · Hydroclimatology and land–atmosphere · Drought indices (SPI, SPEI, PDSI, EDDI) and drought event characteristics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<monthly,$s>[precipitation,reference_evapotranspiration]`
- Out `file`: `$k<monthly,$s>[drought_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `scales` | integer[] | `[3,6,12]` |  |
| `distribution` | string (loglogistic, pearson3, gev) | `"loglogistic"` |  |
| `calibration_start` | string |  |  |
| `calibration_end` | string |  |  |

## Methods

### SPEI with a three-parameter log-logistic distribution (Vicente-Serrano) (`spei.loglogistic`)
Compute the climatic water balance D = P − ET0 per month; accumulate over k months; fit a three-parameter log-logistic distribution per calendar month by unbiased probability-weighted moments; transform cumulative probabilities to standard normal quantiles.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: VicenteSerrano2010 (); Begueria2014 ()
- Implementations: `r:SPEI::spei`, `python:xclim.indicators.atmos.standardized_precipitation_evapotranspiration_index`
- Validation sources: published: SPEIbase global SPEI database (CSIC); cross_implementation: SPEI::spei versus xclim fisk SPEI
- Runs: package call `SPEI::spei`, tested: 2026-11-08, generic caller through the runner: NASA POWER monthly precipitation minus Hargreaves PET (pyet) 1991-2020

### SPEI with a Pearson type III distribution (`spei.pearson3`)
Use when: Testing the sensitivity of SPEI to the distribution.

Compute the climatic water balance P − ET0, accumulate over k months, fit a Pearson type III distribution per calendar month over the calibration period, and transform cumulative probabilities to standard normal quantiles.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: VicenteSerrano2010 (); Stagge2015 (Stagge, J. H., Tallaksen, L. M., Gudmundsson, L., Van Loon, A. F., & Stahl, K. (2015). Candidate distributions for climatological drought indices (SPI and SPEI). International Journal of Climatology, 35(13), 4027–4040.)
- Implementations: `python:climate_indices.indices.spei`
- Validation sources: package_tests: climate_indices test fixtures for SPEI
- Runs: through `hydro-r-spei` (no separate library entry)

Skills that run this capability: `hydro-r-spei` (validated).

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Pitfalls
- SPEI depends on the PET method: temperature-only PET, Thornthwaite in particular, overstates drying under warming relative to FAO-56; name the method and test sensitivity when trends matter.

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
