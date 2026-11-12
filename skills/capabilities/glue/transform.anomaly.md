---
name: transform.anomaly
description: Anomalies from a climatology (fixed or sliding base period) (Connectivity).
---

# Anomalies from a climatology (fixed or sliding base period)

`transform.anomaly` · Connectivity · Climatologies, anomalies, standardization, detrending, deseasonalizing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- In `climatology`: `$k<static,$s>[$v]:climatology (optional)`
- Out `file`: `$k<$t,$s>[$v]:anomaly`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `base_start` | string |  |  |
| `base_end` | string |  |  |
| `by` | string | `"month"` |  |
| `sliding_base` | string |  | e.g. '30y/5y' for centred 30-year bases updated every 5 years (NOAA CPC ONI) |

## Methods

### Anomalies from a fixed base-period climatology (`anomaly.fixed_base`)
Subtract from each value the climatology of its calendar period computed over the base period.
- Implementations: `python:xarray.Dataset.groupby`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Anomalies from sliding 30-year base periods (NOAA CPC convention) (`anomaly.sliding_base`)
For each 5-year block, compute monthly climatologies over the centred 30-year base period that NOAA CPC assigns to it (e.g. 1991–2020 for 2006–2010 onward); subtract the matching climatology.
- References: Huang2017ersst (Huang, B., et al. (2017). Extended Reconstructed Sea Surface Temperature, version 5 (ERSSTv5). Journal of Climate, 30, 8179–8205.)
- Implementations: `python:xarray.Dataset.groupby`
- Validation sources: published: NOAA CPC Oceanic Nino Index table
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
