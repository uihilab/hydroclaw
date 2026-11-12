---
name: sealevel.extremes.still_water
description: Extreme still-water levels from monthly extremes (exceedance probability levels) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Extreme still-water levels from monthly extremes (exceedance probability levels)

`sealevel.extremes.still_water` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,$s>[sea_level]:block_max`
- In `trend`: `table<static,$s>[sea_level]:trend (optional)`
- In `datums`: `table<static,$s>[tidal_datum] (optional)`
- Out `levels`: `table<static,$s>[sea_level]:return_levels`
- Out `fit`: `model<static,$s>[sea_level]:distribution`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `exceedance_probabilities` | number[] | `[0.99,0.5,0.1,0.01]` |  |
| `epoch_year` | integer |  | Year the extremes are referred to after removing the MSL trend |
| `reference_datum` | string | `"MHHW"` |  |

## Methods

### NOAA exceedance probability levels (GEV on annual maxima of monthly extremes) (`still_water.noaa_epl`)
Use when: U.S. gauges and comparison with NOAA exceedance levels.

Remove the station's linear MSL trend from the monthly highest water levels so they refer to the epoch year; take the annual maximum of the detrended monthly extremes in years with enough months; fit a GEV by maximum likelihood and report the 99 %, 50 %, 10 % and 1 % annual exceedance levels with confidence intervals relative to MHHW.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes At least 20 values: checked by `qaqc.completeness`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Zervas2013 (Zervas, C. (2013). Extreme water levels of the United States 1893–2010 (NOAA Technical Report NOS CO-OPS 067). NOAA National Ocean Service.)
- Implementations: `python:scipy.stats.genextreme.fit`, `r:extRemes::fevd`
- Validation sources: published: NOAA CO-OPS extreme water levels (exceedance probability levels) per station
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### r-largest annual events GEV (`still_water.r_largest`)
Use when: Short records.

After removing the MSL trend, take the r largest independent monthly maxima of each year; fit the r-largest order-statistics GEV likelihood and compute return levels; choose r by stability of the parameters.
- Assumes No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Assumes Observations are serially independent: checked by `stats.autocorrelation`
- Assumes The chosen distribution fits the sample: checked by `stats.goodness_of_fit`
- References: Smith1986 (Smith, R. L. (1986). Extreme value theory based on the r largest annual events. Journal of Hydrology, 86(1–2), 27–43.); Haigh2010 (Haigh, I. D., Nicholls, R., & Wells, N. (2010). A comparison of the main methods for estimating probabilities of extreme still water levels. Coastal Engineering, 57(9), 838–849.)
- Implementations: `r:ismev::rlarg.fit`
- Validation sources: cross_implementation: r = 1 reduces to the annual-maxima GEV (extRemes::fevd)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`
- Observations are serially independent: checked by `stats.autocorrelation`
- At least 20 values: checked by `qaqc.completeness`
- The chosen distribution fits the sample: checked by `stats.goodness_of_fit`

## Reporting
- Epoch year and reference datum with every exceedance-probability level.

## Where its data come from and go
- Fed by: dataset `noaa-coops-msl-monthly`, dataset `noaa-coops-datums`, dataset `noaa-coops-sea-level-trends`, `tide.datums` (Tidal datums (MHHW, MHW, MSL, MTL, MLW, MLLW, GT) from water levels), `sealevel.acceleration` (Sea-level acceleration from a quadratic fit), `sealevel.vlm.adjust` (Convert a relative sea-level trend to a geocentric (absolute) trend with vertical land motion)
- Shared transforms that can prepare its input: `transform.block_maxima`, `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `geo.zonal_stats`, `qaqc.completeness`, `trend.monotonic`
- Also accepted by 23 analyses that take any series.
