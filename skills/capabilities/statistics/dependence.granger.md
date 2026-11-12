---
name: dependence.granger
description: Directional (causal) dependence between two series (Statistics).
---

# Directional (causal) dependence between two series

`dependence.granger` · Statistics · Correlation, lagged and causal dependence, copulas. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `other`: `series<$t,*>[$w]`
- Out `file`: `table<static,$s>[$v,$w]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `max_lag` | integer | `4` |  |
| `method` | string (granger, ccm) | `"granger"` |  |

## Methods

### Granger causality F-test (`granger.var_f`)
Fit autoregressions of y on its own lags with and without lags 1..p of x on stationary (differenced if necessary) series; an F (or Wald) test of the added lags tests whether x Granger-causes y; repeat in the other direction.
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- References: Granger1969 (Granger, C. W. J. (1969). Investigating causal relations by econometric models and cross-spectral methods. Econometrica, 37(3), 424–438.)
- Implementations: `python:statsmodels.tsa.stattools.grangercausalitytests`, `r:lmtest::grangertest`, `r:vars::causality`
- Validation sources: cross_implementation: statsmodels grangercausalitytests (ssr F test) versus lmtest::grangertest
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Convergent cross mapping (`ccm.sugihara`)
Embed the putative effect series in lagged coordinates (embedding dimension from simplex projection); predict the putative cause from nearest neighbours on that shadow manifold for increasing library sizes; cross-map skill that rises and converges with library size indicates causal forcing in nonlinear coupled systems.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- References: Sugihara2012 (Sugihara, G., May, R., Ye, H., Hsieh, C., Deyle, E., Fogarty, M., & Munch, S. (2012). Detecting causality in complex ecosystems. Science, 338(6106), 496–500.)
- Implementations: `python:pyEDM.CCM`, `r:rEDM::CCM`
- Validation sources: cross_implementation: pyEDM.CCM versus rEDM::CCM (shared cppEDM core) on the sardine-anchovy-SST example data
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- Regular sampling interval: checked by `qaqc.completeness`
