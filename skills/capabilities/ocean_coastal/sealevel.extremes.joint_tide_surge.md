---
name: sealevel.extremes.joint_tide_surge
description: Extreme sea levels by joint probability of tide and surge (Physical oceanography, coastal hydrodynamics and sea level).
---

# Extreme sea levels by joint probability of tide and surge

`sealevel.extremes.joint_tide_surge` · Physical oceanography, coastal hydrodynamics and sea level · Sea-level change, land motion, extreme still-water levels, high-tide flooding and rise scenarios. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<hourly,$s>[sea_level]:prediction`
- In `residual`: `series<hourly,$s>[sea_level]:residual (optional)`
- In `surge`: `series<event,$s>[skew_surge,tidal_prediction] (optional)`
- Out `file`: `table<static,$s>[sea_level]:return_levels`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `return_periods` | number[] | `[2,10,50,100,200,1000]` |  |
| `threshold_quantile` | number | `0.99` |  |

## Methods

### Joint probability method (tide and hourly surge) (`joint.jpm`)
Build the empirical distribution of predicted hourly tide over a nodal cycle and of the hourly non-tidal residual (with a fitted tail); convolve them assuming independence and convert the hourly exceedance probabilities of the total level to annual return levels with an extremal index.
- Assumes Skew surge (or residual) is statistically independent of the predicted tide: checked by `tide.surge_dependence`
- References: PughWoodworth2014 (Pugh, D., & Woodworth, P. (2014). Sea-level science: Understanding tides, surges, tsunamis and mean sea-level changes. Cambridge University Press.); Haigh2010 (Haigh, I. D., Nicholls, R., & Wells, N. (2010). A comparison of the main methods for estimating probabilities of extreme still water levels. Coastal Engineering, 57(9), 838–849.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Skew surge joint probability method (`joint.ssjpm`)
Fit a generalized Pareto tail above a high threshold to skew surges, with the empirical distribution below; convolve with the distribution of predicted high waters over a nodal cycle assuming independence; adjust for clustering with an extremal index and convert to annual return levels.
- Assumes Skew surge (or residual) is statistically independent of the predicted tide: checked by `tide.surge_dependence`
- References: Batstone2013 (Batstone, C., Lawless, M., Tawn, J., Horsburgh, K., Blackman, D., McMillan, A., Worth, D., Laeger, S., & Hunt, T. (2013). A UK best-practice approach for extreme sea-level analysis along complex topographic coastlines. Ocean Engineering, 71, 28–39.); Williams2016 (Williams, J., Horsburgh, K. J., Williams, J. A., & Proctor, R. N. F. (2016). Tide and skew surge independence: New insights for flood risk. Geophysical Research Letters, 43(12), 6410–6417.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Skew surge (or residual) is statistically independent of the predicted tide: checked by `tide.surge_dependence`
- No trend or shift in the distribution over the record: checked by `trend.monotonic`, `changepoint.single`

## Where its data come from and go
- Fed by: dataset `noaa-coops-predictions`, `tide.skew_surge` (Skew surge per tidal cycle)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 22 analyses that take any series.
