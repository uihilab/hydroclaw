---
name: groundwater.level_statistics
description: Annual groundwater-level statistics and the percentile of the latest reading (Land hydrology).
---

# Annual groundwater-level statistics and the percentile of the latest reading

`groundwater.level_statistics` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[groundwater_level]`
- Out `file`: `table<annual,$s>[groundwater_level]:metrics`
- Out `summary`: `table<static,$s>[groundwater_level]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `year_start_month` | integer | `10` |  |
| `orientation` | string (head, depth) |  |  |

## Methods

### Annual statistics and percentile of the latest reading (`gwstats.annual`)
Per well and water year: number of readings, mean, minimum, maximum, range and dates of the extremes; the latest reading ranked among readings of the same calendar month (Weibull plotting position).
- References: USGS_NWIS ()
- Implementations: `python:pandas.DataFrame.groupby`
- Runs: through `hydro-groundwater-analysis` (no separate library entry)

Skills that run this capability: `hydro-groundwater-analysis`.

## Where its data come from and go
- Fed by: dataset `usgs-nwis-groundwater-daily`, dataset `usgs-nwis-groundwater-field`, dataset `usgs-groundwater-field-area`, dataset `usgs-groundwater-daily-area`, dataset `ca-dwr-periodic-gwl`, dataset `ca-dwr-periodic-gwl-area`, dataset `usgs-ngwmn-levels`, `groundwater.hydrograph_model` (Groundwater hydrograph model (head response to precipitation and evaporation)), `groundwater.sgi` (Standardized Groundwater Index (SGI)), `groundwater.barometric_efficiency` (Barometric efficiency and barometric-response correction of water levels)
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 21 analyses that take any series.
