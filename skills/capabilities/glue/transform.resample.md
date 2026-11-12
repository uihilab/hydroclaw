---
name: transform.resample
description: Temporal aggregation (sum, mean, min, max, median) to a coarser step (Connectivity).
---

# Temporal aggregation (sum, mean, min, max, median) to a coarser step

`transform.resample` · Connectivity · Temporal aggregation, windows and alignment. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `series<{target_freq},$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `target_freq` | string (daily, monthly, seasonal, annual) |  |  |
| `agg` | string (sum, mean, min, max, median) | `"mean"` |  |
| `min_coverage` | number | `0.9` |  |
| `year_start_month` | integer | `1` | 10 for U.S. water years |

## Methods

### Calendar or water-year aggregation with a coverage rule (`resample.pandas`)
Group values by target period (calendar or water year from year_start_month); apply the aggregate; leave a period blank when fewer than min_coverage of its source steps are present.
- Implementations: `python:pandas.DataFrame.resample`, `python:xarray.Dataset.resample`
- Validation sources: cross_implementation: pandas versus xarray on the same series
- Runs: through `hydro-resample` (no separate library entry)

Skills that run this capability: `hydro-resample`.

## Assumptions and their checks
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
