---
name: climate.compound
description: Compound hot–dry, hot–wet, cold–dry and cold–wet day counts and concurrent events (Hydroclimatology and land–atmosphere).
---

# Compound hot–dry, hot–wet, cold–dry and cold–wet day counts and concurrent events

`climate.compound` · Hydroclimatology and land–atmosphere · ETCCDI climate-extreme indices, heat waves and compound hot–dry events. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[air_temperature,precipitation]`
- Out `file`: `series<{freq},$s>[count]:counts`
- Out `events`: `events<event,$s>[air_temperature,precipitation]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `freq` | string (annual, seasonal, monthly) | `"annual"` |  |
| `base_start` | string |  |  |
| `base_end` | string |  |  |
| `combination` | string (warm_dry, warm_wet, cold_dry, cold_wet) | `"warm_dry"` |  |

## Methods

### Joint-quantile compound days (warm/cold × dry/wet) (`compound.joint_quantile_days`)
Compute base-period 25th and 75th percentiles of daily mean temperature (by day of year) and of wet-day precipitation; count days per period on which temperature is above the 75th (warm) or below the 25th (cold) percentile and precipitation is below the 25th (dry) or above the 75th (wet) percentile.
- References: Beniston2009 (Beniston, M. (2009). Trends in joint quantiles of temperature and precipitation in Europe since 1901 and projected for 2100. Geophysical Research Letters, 36(7), L07707.); Bourgault2023 (Bourgault, P., Huard, D., Smith, T. J., Logan, T., Aoun, A., Lavoie, J., et al. (2023). xclim: xarray-based climate data analytics. Journal of Open Source Software, 8(85), 5415.)
- Implementations: `python:xclim.indicators.atmos.warm_and_dry_days`
- Validation sources: package_tests: xclim compound-index tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Concurrent droughts and heat waves (`compound.concurrent_drought_heat`)
Identify drought months from a standardized precipitation index below a threshold and heat-wave days from a percentile threshold of temperature; count concurrent events per period and compare their frequency with that expected from the marginal frequencies under independence.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Mazdiyasni2015 (Mazdiyasni, O., & AghaKouchak, A. (2015). Substantial increase in concurrent droughts and heatwaves in the United States. Proceedings of the National Academy of Sciences, 112(37), 11484–11489.); Zscheischler2018 (Zscheischler, J., Westra, S., van den Hurk, B. J. J. M., Seneviratne, S. I., Ward, P. J., Pitman, A., et al. (2018). Future climate risk from compound events. Nature Climate Change, 8(6), 469–477.)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `nrcs-snotel-daily`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 62 analyses that take any series.
