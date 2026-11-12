---
name: snow.metrics
description: Annual snowpack metrics (peak SWE and date, melt-out date, snow duration, melt rate) (Land hydrology).
---

# Annual snowpack metrics (peak SWE and date, melt-out date, snow duration, melt rate)

`snow.metrics` · Land hydrology · Snowmelt models and snowpack metrics. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[snow_water_equivalent]`
- Out `file`: `table<annual,$s>[snow_water_equivalent]:signatures`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `year_start_month` | integer | `10` |  |
| `snow_free_threshold_mm` | number | `0` |  |

## Methods

### Water-year SWE metrics (`swe.water_year_metrics`)
For each water year report peak SWE and its date, first and last days with SWE above the snow-free threshold, snow-covered duration and mean melt rate from peak to melt-out.
- References: TrujilloMolotch2014 (Trujillo, E., & Molotch, N. P. (2014). Snowpack regimes of the Western United States. Water Resources Research, 50, 5611–5623.)
- Implementations: `python:pandas.DataFrame.groupby`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `camels-us-forcing-daymet`, dataset `nrcs-snotel-daily`, `snow.melt_model` (Snow accumulation and melt model (SWE from precipitation and temperature))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.anomaly`, `transform.standardize`
- Also accepted by 19 analyses that take any series.
