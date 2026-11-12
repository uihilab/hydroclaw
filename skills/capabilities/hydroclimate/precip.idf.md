---
name: precip.idf
description: Precipitation-frequency estimates and IDF curves from annual maxima by duration (Hydroclimatology and land–atmosphere).
---

# Precipitation-frequency estimates and IDF curves from annual maxima by duration

`precip.idf` · Hydroclimatology and land–atmosphere · Annual maxima of n-hour and n-day totals and intensity–duration–frequency curves. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<annual,$s>[precipitation]:block_max`
- Out `file`: `table<static,$s>[precipitation]:return_levels`
- Out `fit`: `model<static,$s>[precipitation]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `return_periods` | number[] | `[2,5,10,25,50,100,200,500,1000]` |  |
| `confidence` | number | `0.9` |  |

## Methods

### At-site GEV by L-moments for each duration (`idf.at_site_gev`)
For each duration fit a GEV distribution to the annual maxima by L-moments (the same fit as extremes.block_maxima.return_levels); compute depths for each return period; enforce that depths increase with duration; intensities are depth divided by duration.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes At least 20 values: checked by `qaqc.completeness`
- References: Hosking1990 (); Bonnin2011atlas14 (Bonnin, G. M., Martin, D., Lin, B., Parzybok, T., Yekta, M., & Riley, D. (2011). Precipitation-frequency atlas of the United States: Vol. 1, Version 5.0. Semiarid Southwest (NOAA Atlas 14). NOAA National Weather Service.)
- Implementations: `python:lmoments3.distr.gev.lmom_fit`, `r:lmom::pelgev`
- Validation sources: published: NOAA Atlas 14 point precipitation-frequency estimates (PFDS)
- Runs: library script `r/idf.lmom.R`, tested: 2026-11-09, through the runner: sliding annual maxima of the gridMET daily cell at 30.03N 90.14W (Hydro-climate_impact study data), 1995-01-01 to 2026-10-28; GEV by L-moments for 24h-10d, T = 2, 10, 100, 1,000-sample bootstrap limits; depths increase with duration without adjustment

### Regional L-moment frequency analysis (NOAA Atlas 14 approach) (`idf.regional_lmom`)
Scale each station's annual maxima by its mean (index flood); form regions and test discordancy and heterogeneity; choose the regional distribution by the L-moment goodness-of-fit statistic (GEV in Atlas 14); site quantiles are the regional growth curve times the site mean; confidence limits by Monte Carlo simulation.
- Assumes Sites in a region share a growth curve: checked by `frequency.regional.heterogeneity`
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- References: HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.); Bonnin2011atlas14 (Bonnin, G. M., Martin, D., Lin, B., Parzybok, T., Yekta, M., & Riley, D. (2011). Precipitation-frequency atlas of the United States: Vol. 1, Version 5.0. Semiarid Southwest (NOAA Atlas 14). NOAA National Weather Service.)
- Implementations: `r:lmomRFA::regfit`
- Validation sources: published: NOAA Atlas 14 point precipitation-frequency estimates (PFDS)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Duration-dependent GEV fitted jointly across durations (Koutsoyiannis) (`idf.duration_dependent_gev`)
Model annual maximum intensities of all durations with one GEV whose scale decays with duration as σ0/(d + θ)^η and whose location is proportional to scale; fit all parameters jointly by maximum likelihood; IDF curves are the quantiles of this model, consistent across durations.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes At least 20 values: checked by `qaqc.completeness`
- References: Koutsoyiannis1998 (Koutsoyiannis, D., Kozonis, D., & Manetas, A. (1998). A mathematical framework for studying rainfall intensity-duration-frequency relationships. Journal of Hydrology, 206(1–2), 118–135.); Ulrich2020 (Ulrich, J., Jurado, O. E., Peter, M., Scheibel, M., & Rust, H. W. (2020). Estimating IDF curves consistently over durations with spatial covariates. Water, 12(11), 3119.)
- Implementations: `r:IDF::gev.d.fit`
- Validation sources: package_tests: IDF package examples
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 20 values: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: `precip.annual_maxima.durations` (Annual maxima of n-minute, n-hour and n-day precipitation totals)
- Shared transforms that can prepare its input: `transform.block_maxima`
- Also accepted by 23 analyses that take any series.
