---
name: climate.extremes.temperature
description: ETCCDI temperature-extreme indices (TXx, TNn, FD, SU, ID, TR, TX90p, TN10p, WSDI, CSDI, GSL, DTR) (Hydroclimatology and land–atmosphere).
---

# ETCCDI temperature-extreme indices (TXx, TNn, FD, SU, ID, TR, TX90p, TN10p, WSDI, CSDI, GSL, DTR)

`climate.extremes.temperature` · Hydroclimatology and land–atmosphere · ETCCDI climate-extreme indices, heat waves and compound hot–dry events. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<daily,$s>[air_temperature_max,air_temperature_min]`
- Out `file`: `$k<{freq},$s>[climate_extreme_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `indices` | string[] | `["txx","txn","tnx","tnn","fd","su","id","tr","tx90p","tx10p","tn90p","tn10p","wsdi","csdi","gsl","dtr"]` |  |
| `freq` | string (annual, monthly, seasonal) | `"annual"` |  |
| `base_start` | string | `"1961"` |  |
| `base_end` | string | `"1990"` |  |

## Methods

### ETCCDI temperature indices (`etccdi.temperature`)
TXx, TXn, TNx, TNn are period extremes of daily Tmax and Tmin; FD, SU, ID, TR count days with Tmin < 0, Tmax > 25, Tmax < 0 and Tmin > 20 degC; TX90p and TN10p are percentages of days beyond base-period percentiles from 5-day windows; WSDI and CSDI count days in runs of at least 6 days beyond those percentiles; GSL and DTR follow the ETCCDI definitions.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Zhang2011 (Zhang, X., Alexander, L., Hegerl, G. C., Jones, P., Klein Tank, A., Peterson, T. C., Trewin, B., & Zwiers, F. W. (2011). Indices for monitoring changes in extremes based on daily temperature and precipitation data. WIREs Climate Change, 2(6), 851–870.); Zhang2005 (Zhang, X., Hegerl, G., Zwiers, F. W., & Kenyon, J. (2005). Avoiding inhomogeneity in percentile-based indices of temperature extremes. Journal of Climate, 18(11), 1641–1651.)
- Implementations: `python:xclim.indicators.atmos.tx_max`, `python:icclim.index`
- Validation sources: cross_implementation: xclim versus icclim temperature indices
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- No inhomogeneities from station moves or instrument changes: checked by `changepoint.single`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `prism-daily`, dataset `daymet`, dataset `gridmet`, dataset `cmip6-pangeo-daily`, dataset `camels-us-forcing-daymet`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
