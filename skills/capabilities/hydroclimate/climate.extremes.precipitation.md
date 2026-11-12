---
name: climate.extremes.precipitation
description: ETCCDI precipitation-extreme indices (Rx1day, Rx5day, R95pTOT, R10mm, SDII, PRCPTOT, CDD, CWD) (Hydroclimatology and land–atmosphere).
---

# ETCCDI precipitation-extreme indices (Rx1day, Rx5day, R95pTOT, R10mm, SDII, PRCPTOT, CDD, CWD)

`climate.extremes.precipitation` · Hydroclimatology and land–atmosphere · ETCCDI climate-extreme indices, heat waves and compound hot–dry events. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<daily,$s>[precipitation]`
- Out `file`: `$k<{freq},$s>[climate_extreme_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `indices` | string[] | `["rx1day","rx5day","r95ptot","r99ptot","r10mm","r20mm","sdii","prcptot","cdd","cwd"]` |  |
| `freq` | string (annual, monthly, seasonal) | `"annual"` |  |
| `wet_day_threshold` | number | `1` |  |
| `base_start` | string | `"1961"` |  |
| `base_end` | string | `"1990"` |  |

## Methods

### ETCCDI precipitation indices (`etccdi.precipitation`)
Rx1day and Rx5day are the period maxima of 1-day and 5-day totals; R10mm and R20mm count days at or above 10 and 20 mm; SDII is total wet-day precipitation divided by wet days (≥ 1 mm); PRCPTOT is total wet-day precipitation; R95pTOT and R99pTOT sum wet-day amounts above the base-period 95th and 99th wet-day percentiles; CDD and CWD are the longest runs of dry (< 1 mm) and wet days.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Zhang2011 (Zhang, X., Alexander, L., Hegerl, G. C., Jones, P., Klein Tank, A., Peterson, T. C., Trewin, B., & Zwiers, F. W. (2011). Indices for monitoring changes in extremes based on daily temperature and precipitation data. WIREs Climate Change, 2(6), 851–870.); Bourgault2023 (Bourgault, P., Huard, D., Smith, T. J., Logan, T., Aoun, A., Lavoie, J., et al. (2023). xclim: xarray-based climate data analytics. Journal of Open Source Software, 8(85), 5415.)
- Implementations: `python:xclim.indicators.atmos.max_n_day_precipitation_amount`, `python:icclim.index`
- Validation sources: cross_implementation: xclim versus icclim precipitation indices
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Not in the graph yet
- Wet-day and dry-day fractions with mean spell lengths; the procedure proposed no method id.

## Assumptions and their checks
- No inhomogeneities from station moves or instrument changes: checked by `changepoint.single`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Checks
- Daily precipitation in mm, with completeness checked per year (`qaqc.completeness`).
- Use one wet-day threshold (`wet_day_threshold`, 1 mm by default) across all products compared.

## Reporting
- A table per dataset with the wet-day threshold, wet-day fraction, SDII, CDD, CWD, R95pTOT and PRCPTOT.

## Pitfalls
- Gridded products average over cells, so they show more wet days and lower intensities than gauges; compare like with like or regrid first.
- Wet-day statistics are sensitive to the threshold and to drizzle in reanalyses; report the threshold with every number.

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `prism-daily`, dataset `daymet`, dataset `gridmet`, dataset `chirps`, dataset `cmip6-pangeo-daily`, dataset `camels-us-forcing-daymet`, dataset `nrcs-snotel-daily`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
