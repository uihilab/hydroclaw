---
name: stats.percentile_rank
description: Percentile of a value vs. record (Land hydrology).
---

# Percentile of a value vs. record

`stats.percentile_rank` · Land hydrology · Streamflow QA, flow-duration curves, signatures and timing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:quantiles`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `current_value` | number |  |  |
| `current_date` | string |  |  |
| `compare_to` | string (same_day, same_month, record) | `"same_day"` |  |

## Methods

### Weibull percentile against same-day, same-month or full record (`pct.weibull`)
Select the comparison sample (values on the same calendar day, the same month, or the whole record); rank the value among them by the Weibull plotting position; classify into USGS percentile classes (<10, 10-24, 25-75, 76-90, >90).
- Implementations: `python:scipy.stats.percentileofscore`
- Runs: through `hydro-percentile-rank` (no separate library entry)

Skills that run this capability: `hydro-percentile-rank`.
