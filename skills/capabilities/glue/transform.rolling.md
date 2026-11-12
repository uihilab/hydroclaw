---
name: transform.rolling
description: Moving-window statistic (Connectivity).
---

# Moving-window statistic

`transform.rolling` · Connectivity · Temporal aggregation, windows and alignment. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `series<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `window` | integer |  |  |
| `agg` | string | `"mean"` |  |
| `center` | boolean | `false` |  |

## Methods

### Moving-window statistic (`rolling.pandas`)
Apply the statistic over a window of n consecutive steps (trailing or centred); windows with missing values are left blank.
- Implementations: `python:pandas.DataFrame.rolling`
- Validation sources: cross_implementation: pandas versus xarray rolling
- Runs: package call `pandas.Series.rolling`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 daily flow 1991-2020, 7-day window
