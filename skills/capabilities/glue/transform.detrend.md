---
name: transform.detrend
description: Remove a fitted trend (linear, polynomial or LOESS) (Connectivity).
---

# Remove a fitted trend (linear, polynomial or LOESS)

`transform.detrend` · Connectivity · Climatologies, anomalies, standardization, detrending, deseasonalizing. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- Out `file`: `$k<$t,$s>[$v]:detrended`
- Out `trend`: `table<static,$s>[$v]:trend`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (linear, polynomial, loess) | `"linear"` |  |
| `degree` | integer | `1` |  |

## Methods

### Least-squares linear detrending (`detrend.linear`)
Fit value = a + b·t by ordinary least squares; return residuals and the fitted slope.
- Implementations: `python:scipy.signal.detrend`
- Runs: package call `scipy.signal.detrend`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 annual mean flow 1991-2020
