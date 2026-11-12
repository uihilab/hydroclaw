---
name: transform.climatology
description: Climatology per calendar period over a base period (Connectivity).
---

# Climatology per calendar period over a base period

`transform.climatology` · Connectivity · Climatologies, anomalies, standardization, detrending, deseasonalizing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- Out `file`: `$k<static,$s>[$v]:climatology`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `base_start` | string |  |  |
| `base_end` | string |  |  |
| `by` | string (month, dayofyear, season) | `"month"` |  |
| `stat` | string | `"mean"` |  |

## Methods

### Calendar-period climatology (`climatology.xarray`)
Select the base period; group by calendar month (or day of year or season); take the statistic of each group.
- Implementations: `python:xarray.Dataset.groupby`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
