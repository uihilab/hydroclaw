---
name: precip.annual_maxima.durations
description: Annual maxima of n-minute, n-hour and n-day precipitation totals (Hydroclimatology and land–atmosphere).
---

# Annual maxima of n-minute, n-hour and n-day precipitation totals

`precip.annual_maxima.durations` · Hydroclimatology and land–atmosphere · Annual maxima of n-hour and n-day totals and intensity–duration–frequency curves. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[precipitation]`
- Out `file`: `series<annual,$s>[precipitation]:block_max`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `durations` | string[] | `["1h","2h","3h","6h","12h","24h","2d","3d","4d","7d","10d"]` |  |
| `window` | string (sliding, fixed) | `"sliding"` |  |
| `year_start_month` | integer | `1` |  |
| `min_coverage` | number | `0.85` |  |

## Methods

### Annual maxima of sliding-window totals (unconstrained) (`amax.sliding_window`)
Use when: Wherever the record allows, since fixed-interval maxima (clock hours, observation days) underestimate sliding-window maxima.

For each duration compute moving-window precipitation totals at the record's native step; take each year's maximum from years meeting the coverage rule; one column per duration.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Bonnin2011atlas14 (Bonnin, G. M., Martin, D., Lin, B., Parzybok, T., Yekta, M., & Riley, D. (2011). Precipitation-frequency atlas of the United States: Vol. 1, Version 5.0. Semiarid Southwest (NOAA Atlas 14). NOAA National Weather Service.)
- Implementations: `python:pandas.DataFrame.rolling`
- Validation sources: published: NOAA Atlas 14 annual maximum series by station (PFDS supplementary data)
- Runs: library script `python/amax.pandas.py`, tested: 2026-11-09, through the runner: gridMET daily cell at 30.03N 90.14W (Hydro-climate_impact study data), 1995-01-01 to 2026-10-28; durations 24h-10d, 31 complete years, 2026 dropped by the coverage rule, 1h skipped as finer than the daily step

### Annual maxima of fixed-interval totals with conversion factors (`amax.fixed_interval`)
Sum precipitation over fixed clock hours or observation days; take annual maxima per duration; multiply by the empirical constrained-to-unconstrained conversion factors of TP-40 and NOAA Atlas 14 so maxima approximate sliding-window values.
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Hershfield1961 (Hershfield, D. M. (1961). Rainfall frequency atlas of the United States for durations from 30 minutes to 24 hours and return periods from 1 to 100 years (Technical Paper No. 40). U.S. Weather Bureau.); Bonnin2011atlas14 (Bonnin, G. M., Martin, D., Lin, B., Parzybok, T., Yekta, M., & Riley, D. (2011). Precipitation-frequency atlas of the United States: Vol. 1, Version 5.0. Semiarid Southwest (NOAA Atlas 14). NOAA National Weather Service.)
- Implementations: `python:pandas.DataFrame.resample`
- Validation sources: published: NOAA Atlas 14 documentation of conversion factors and annual maximum series
- Runs: library script `python/amax.pandas.py`, tested: 2026-11-09, through the runner: gridMET daily cell at 30.03N 90.14W (Hydro-climate_impact study data), 1995-01-01 to 2026-10-28; durations 24h-10d with the Hershfield 1.13 factor on the 1-day duration

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `ghcnd`, dataset `nclimdiv`, dataset `agrimet`, dataset `meteostat-daily`, dataset `open-meteo-archive`, dataset `ameriflux-base`, dataset `camels-us-forcing-daymet`, dataset `nrcs-snotel-daily`
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Feeds: `precip.idf` (Precipitation-frequency estimates and IDF curves from annual maxima by duration), `balance.catchment` (Catchment water balance)
- Also accepted by 64 analyses that take any series.
