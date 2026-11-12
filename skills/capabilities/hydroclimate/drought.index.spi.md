---
name: drought.index.spi
description: Standardized Precipitation Index (Hydroclimatology and land–atmosphere).
---

# Standardized Precipitation Index

`drought.index.spi` · Hydroclimatology and land–atmosphere · Drought indices (SPI, SPEI, PDSI, EDDI) and drought event characteristics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<monthly,$s>[precipitation]`
- Out `file`: `$k<monthly,$s>[drought_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `scales` | integer[] | `[3,6,12]` |  |
| `distribution` | string (gamma, pearson3) | `"gamma"` |  |
| `calibration_start` | string |  |  |
| `calibration_end` | string |  |  |

## Methods

### SPI with a gamma distribution fitted by maximum likelihood (McKee) (`spi.gamma_mle`)
Use when: Standard (WMO) SPI.

Accumulate monthly precipitation over k months; for each calendar month fit a two-parameter gamma distribution to the non-zero totals of the calibration period by maximum likelihood (Thom's approximation) and mix in the probability of zero; transform cumulative probabilities to standard normal quantiles.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: McKee1993 (); Thom1958 (); Guttman1999 (Guttman, N. B. (1999). Accepting the standardized precipitation index: A calculation algorithm. Journal of the American Water Resources Association, 35(2), 311–322.)
- Implementations: `python:climate_indices.indices.spi`, `python:xclim.indicators.atmos.standardized_precipitation_index`
- Validation sources: published: NOAA NCEI nClimDiv SPI by climate division (climdiv-sp01dv … sp24dv); cross_implementation: climate_indices versus xclim gamma-ML SPI
- Runs: through `hydro-r-spei`, `hydro-spi-computation` (no separate library entry)

### SPI with a gamma distribution fitted by unbiased probability-weighted moments (`spi.gamma_pwm`)
Use when: Consistency with SPEI computed by the same package.

Accumulate monthly precipitation over k months; for each calendar month fit a gamma distribution to the non-zero totals by unbiased probability-weighted moments and mix in the probability of zero; transform cumulative probabilities to standard normal quantiles.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: McKee1993 (); Begueria2014 ()
- Implementations: `r:SPEI::spi`, `python:xclim.indicators.atmos.standardized_precipitation_index`
- Validation sources: cross_implementation: SPEI::spi versus xclim PWM SPI (done for hydro-r-spei against hydro-spi-computation)
- Runs: package call `SPEI::spi`, tested: 2026-11-08, generic caller through the runner: NASA POWER monthly precipitation 1991-2020 at 38.95N 77.13W, scales 3/6/12

### SPI with a Pearson type III distribution (`spi.pearson3`)
Use when: Arid climates where the gamma distribution fits poorly.

Accumulate monthly precipitation over k months; fit a Pearson type III distribution per calendar month over the calibration period (L-moments), handling zeros as a point mass; transform cumulative probabilities to standard normal quantiles.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Guttman1999 (Guttman, N. B. (1999). Accepting the standardized precipitation index: A calculation algorithm. Journal of the American Water Resources Association, 35(2), 311–322.); Stagge2015 (Stagge, J. H., Tallaksen, L. M., Gudmundsson, L., Van Loon, A. F., & Stahl, K. (2015). Candidate distributions for climatological drought indices (SPI and SPEI). International Journal of Climatology, 35(13), 4027–4040.)
- Implementations: `python:climate_indices.indices.spi`
- Validation sources: package_tests: climate_indices test fixtures for SPI Pearson III
- Runs: through `hydro-r-spei`, `hydro-spi-computation` (no separate library entry)

Skills that run this capability: `hydro-r-spei` (validated), `hydro-spi-computation` (validated).

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Checks
- `hydro-spi-computation` clips SPI to ±3.09, as climate-indices does.

## Pitfalls
- Gamma fits by MLE and by PWM give different values for the same data; do not mix them within a comparison.
- Months with many zeros in arid climates give a truncated distribution; SPI near its lower bound there is not comparable with humid sites.

## Where its data come from and go
- Fed by: dataset `nclimdiv`, dataset `era5-monthly`, dataset `cmip6-pangeo-monthly`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
