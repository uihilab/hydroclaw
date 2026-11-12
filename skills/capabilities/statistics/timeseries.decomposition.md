---
name: timeseries.decomposition
description: Decomposition into trend, oscillatory and residual components (MSTL, SSA, EEMD) (Statistics).
---

# Decomposition into trend, oscillatory and residual components (MSTL, SSA, EEMD)

`timeseries.decomposition` · Statistics · Time-series models, smoothing and decomposition. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `series<$t,$s>[$v]:residual`
- Out `trend`: `series<$t,$s>[$v]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (mstl, ssa, eemd) | `"ssa"` |  |
| `periods` | integer[] |  |  |
| `window` | integer |  |  |
| `groups` | integer[][] |  |  |

## Methods

### MSTL: decomposition with multiple seasonal periods (`decomp.mstl`)
Iteratively apply STL for each seasonal period in increasing order, each time removing the other seasonal components first; return the trend, each seasonal component and the remainder.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Bandara2021 (Bandara, K., Hyndman, R. J., & Bergmeir, C. (2021). MSTL: A seasonal-trend decomposition algorithm for time series with multiple seasonal patterns. arXiv:2107.13462.); Cleveland1990stl (Cleveland, R. B., Cleveland, W. S., McRae, J. E., & Terpenning, I. (1990). STL: A seasonal-trend decomposition procedure based on loess. Journal of Official Statistics, 6(1), 3–73.)
- Implementations: `python:statsmodels.tsa.seasonal.MSTL`, `r:forecast::mstl`
- Validation sources: cross_implementation: statsmodels MSTL versus forecast::mstl
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Singular spectrum analysis (`decomp.ssa`)
Use when: Separating trend and oscillatory modes.

Embed the series in a trajectory (Hankel) matrix with window length L; take its SVD; group eigentriples (trend, oscillatory pairs, noise) and reconstruct each group by diagonal averaging.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: GolyandinaKorobeynikov2014 (Golyandina, N., & Korobeynikov, A. (2014). Basic singular spectrum analysis and forecasting with R. Computational Statistics & Data Analysis, 71, 934–954.)
- Implementations: `r:Rssa::ssa`, `python:pyts.decomposition.SingularSpectrumAnalysis`
- Validation sources: cross_implementation: Rssa versus pyts reconstructions with identical window length and groups
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Ensemble empirical mode decomposition (`decomp.eemd`)
Use when: Separating trend and oscillatory modes.

Add white noise of fixed amplitude to the series many times; decompose each realization into intrinsic mode functions by sifting; average the corresponding modes across the ensemble; the final residue is the trend.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: WuHuang2009 (Wu, Z., & Huang, N. E. (2009). Ensemble empirical mode decomposition: A noise-assisted data analysis method. Advances in Adaptive Data Analysis, 1(1), 1–41.)
- Implementations: `python:PyEMD.EEMD`, `r:Rlibeemd::eemd`
- Validation sources: cross_implementation: PyEMD EEMD versus Rlibeemd::eemd (agreement in mode periods; stochastic)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
