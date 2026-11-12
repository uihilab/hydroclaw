---
name: stats.goodness_of_fit
description: Goodness of fit of a fitted distribution to its sample (Connectivity).
---

# Goodness of fit of a fitted distribution to its sample

`stats.goodness_of_fit` · Connectivity · Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,$s>[$v]`
- In `fit`: `model<static,$s>[$v]:distribution`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `test` | string (ad, ks, ppcc, cvm) | `"ad"` |  |

## Methods

### Anderson–Darling test with parametric bootstrap (`gof.anderson_darling`)
Compute the Anderson–Darling statistic of the sample against the fitted distribution; obtain the p-value by refitting to samples drawn from the fitted distribution (Monte Carlo).
- References: AndersonDarling1954 ()
- Implementations: `python:scipy.stats.goodness_of_fit`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
