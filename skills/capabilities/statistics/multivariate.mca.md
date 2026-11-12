---
name: multivariate.mca
description: Maximum covariance analysis (SVD of the cross-covariance of two fields) (Statistics).
---

# Maximum covariance analysis (SVD of the cross-covariance of two fields)

`multivariate.mca` · Statistics · Modes of variability (EOF, MCA, CCA) and clustering. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `other`: `grid<$t,grid>[$w]`
- Out `patterns`: `grid<static,grid>[$v,$w]:eofs`
- Out `expansion`: `series<$t,region>[$v,$w]:pcs`
- Out `variance`: `table<static,region>[$v,$w]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `n_modes` | integer | `5` |  |
| `weights` | string | `"sqrt_coslat"` |  |

## Methods

### Maximum covariance analysis by SVD of the cross-covariance matrix (`mca.svd`)
Weight both anomaly fields; form their temporal cross-covariance matrix and take its SVD; paired singular vectors are the coupled patterns, projections give expansion coefficients, and squared singular values give the squared covariance fraction of each mode.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Bretherton1992 (Bretherton, C. S., Smith, C., & Wallace, J. M. (1992). An intercomparison of methods for finding coupled patterns in climate data. Journal of Climate, 5(6), 541–560.)
- Implementations: `python:xeofs.cross.MCA`
- Validation sources: package_tests: xeofs MCA test suite
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
