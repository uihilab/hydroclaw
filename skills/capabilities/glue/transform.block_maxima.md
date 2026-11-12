---
name: transform.block_maxima
description: Block maxima (annual, water-year, seasonal or monthly) (Connectivity).
---

# Block maxima (annual, water-year, seasonal or monthly)

`transform.block_maxima` · Connectivity · Extreme-value sampling (block maxima and minima, peaks over threshold). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `series<{block},$s>[$v]:block_max`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `block` | string (annual, seasonal, monthly) | `"annual"` |  |
| `year_start_month` | integer | `1` |  |
| `min_coverage` | number | `0.9` |  |

## Methods

### Block maxima (`block_maxima.pyextremes`)
Split the record into blocks (calendar or water years, seasons); take the maximum of each block with at least min_coverage of its values present.
- References: Coles2001 (Coles, S. (2001). An introduction to statistical modeling of extreme values. Springer.)
- Implementations: `python:pyextremes.get_extremes`, `python:pandas.DataFrame.resample`
- Validation sources: cross_implementation: pyextremes versus pandas resample max
- Runs: library script `python/block_maxima.pyextremes.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
