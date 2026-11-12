---
name: changepoint.multiple
description: Multiple change points (segmentation) (Connectivity).
---

# Multiple change points (segmentation)

`changepoint.multiple` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:changepoints`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `penalty` | string | `"BIC"` |  |
| `model` | string (mean, meanvar, linear) | `"mean"` |  |

## Methods

### Pruned exact linear time (PELT) segmentation (`changepoint.pelt`)
Minimize the sum of segment costs (normal mean or mean-variance likelihood) plus a penalty per change point by dynamic programming with pruning.
- References: Killick2012 (Killick, R., Fearnhead, P., & Eckley, I. A. (2012). Optimal detection of changepoints with a linear computational cost. Journal of the American Statistical Association, 107, 1590–1598.)
- Implementations: `r:changepoint::cpt.meanvar`, `python:ruptures.Pelt`
- Validation sources: package_tests: changepoint package examples
- Runs: package call `changepoint::cpt.meanvar`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly flow 1991-2020
