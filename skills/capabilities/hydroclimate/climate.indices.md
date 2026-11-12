---
name: climate.indices
description: ETCCDI climate-extreme indices from daily precipitation and temperature (Hydroclimatology and land–atmosphere).
---

# ETCCDI climate-extreme indices from daily precipitation and temperature

`climate.indices` · Hydroclimatology and land–atmosphere · ETCCDI climate-extreme indices, heat waves and compound hot–dry events. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<daily,$s>[precipitation,air_temperature_max,air_temperature_min]`
- Out `file`: `$k<{freq},$s>[climate_extreme_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `indices` | string[] | `["rx1day","rx5day","r95ptot","r10mm","sdii","prcptot","cdd","cwd","txx","tnn","fd","su","id","tr","tx90p","tn10p","wsdi","csdi","gsl","dtr"]` |  |
| `freq` | string (annual, monthly, seasonal) | `"annual"` |  |
| `base_start` | string | `"1961"` |  |
| `base_end` | string | `"1990"` |  |

## Methods

### ETCCDI indices with base-period percentiles (no bootstrap) (`etccdi.fixed_base`)
Compute absolute-threshold indices (Rx1day, Rx5day, R10mm, SDII, PRCPTOT, CDD, CWD, TXx, TNn, FD, SU, ID, TR, GSL, DTR) per period from daily values; compute percentile thresholds from the base period (5-day windows for temperature, wet days ≥ 1 mm for precipitation) and the percentile indices from them.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Zhang2011 (Zhang, X., Alexander, L., Hegerl, G. C., Jones, P., Klein Tank, A., Peterson, T. C., Trewin, B., & Zwiers, F. W. (2011). Indices for monitoring changes in extremes based on daily temperature and precipitation data. WIREs Climate Change, 2(6), 851–870.); Bourgault2023 (Bourgault, P., Huard, D., Smith, T. J., Logan, T., Aoun, A., Lavoie, J., et al. (2023). xclim: xarray-based climate data analytics. Journal of Open Source Software, 8(85), 5415.)
- Implementations: `python:xclim.indicators.atmos.max_1day_precipitation_amount`, `python:icclim.index`
- Validation sources: cross_implementation: xclim versus icclim on the same station records; published: HadEX3 gridded ETCCDI indices (comparison of gridded or station aggregates)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### ETCCDI percentile indices with in-base bootstrap resampling (Zhang) (`etccdi.bootstrap`)
As the fixed-base method, but for years inside the base period compute exceedance rates by replacing that year with each other base year in turn and averaging, which removes the inhomogeneity at the base-period edges.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Zhang2005 (Zhang, X., Hegerl, G., Zwiers, F. W., & Kenyon, J. (2005). Avoiding inhomogeneity in percentile-based indices of temperature extremes. Journal of Climate, 18(11), 1641–1651.); Zhang2011 (Zhang, X., Alexander, L., Hegerl, G. C., Jones, P., Klein Tank, A., Peterson, T. C., Trewin, B., & Zwiers, F. W. (2011). Indices for monitoring changes in extremes based on daily temperature and precipitation data. WIREs Climate Change, 2(6), 851–870.)
- Implementations: `python:xclim.indicators.atmos.tx90p`
- Validation sources: package_tests: xclim bootstrapping tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No inhomogeneities from station moves or instrument changes: checked by `changepoint.single`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `prism-daily`, dataset `daymet`, dataset `gridmet`, dataset `cmip6-pangeo-daily`, dataset `camels-us-forcing-daymet`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
