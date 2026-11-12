---
name: transform.block_minima
description: Block minima of an n-day moving mean (low-flow series) (Connectivity).
---

# Block minima of an n-day moving mean (low-flow series)

`transform.block_minima` · Connectivity · Extreme-value sampling (block maxima and minima, peaks over threshold). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<daily,$s>[$v]`
- Out `file`: `series<{block},$s>[$v]:block_min`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `block` | string (annual, seasonal, monthly) | `"annual"` |  |
| `n_day` | integer | `7` |  |
| `year_start_month` | integer | `4` | Climatic year starting April for U.S. low flows |

## Methods

### Annual minimum n-day mean (climatic year) (`block_minima.nday`)
Compute the n-day moving mean of daily values; take its minimum within each climatic year (April–March for U.S. low flows); years missing more than 10 % of days are excluded.
- References: Riggs1972 (Riggs, H. C. (1972). Low-flow investigations. U.S. Geological Survey Techniques of Water-Resources Investigations, book 4, chap. B1.)
- Implementations: `r:lfstat::MAM`, `python:pandas.DataFrame.rolling`
- Validation sources: published: USGS published 7-day minimum series via SWToolbox-equivalent tables
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
