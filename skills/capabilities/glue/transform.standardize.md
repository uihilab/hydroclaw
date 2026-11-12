---
name: transform.standardize
description: Standardize to z-scores (by calendar period or whole record) (Connectivity).
---

# Standardize to z-scores (by calendar period or whole record)

`transform.standardize` · Connectivity · Climatologies, anomalies, standardization, detrending, deseasonalizing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- Out `file`: `$k<$t,$s>[$v]:standardized`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `by` | string (none, month, dayofyear) | `"month"` |  |

## Methods

### z-scores by calendar period (`standardize.zscore`)
Subtract the mean and divide by the standard deviation of the value's calendar period (or of the whole record).
- Implementations: `python:xarray.Dataset.groupby`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
