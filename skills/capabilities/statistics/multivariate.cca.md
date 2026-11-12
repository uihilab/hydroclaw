---
name: multivariate.cca
description: Canonical correlation analysis of two fields (with PCA pre-filtering) (Statistics).
---

# Canonical correlation analysis of two fields (with PCA pre-filtering)

`multivariate.cca` · Statistics · Modes of variability (EOF, MCA, CCA) and clustering. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- In `other`: `grid<$t,grid>[$w]`
- Out `patterns`: `grid<static,grid>[$v,$w]:eofs`
- Out `expansion`: `series<$t,region>[$v,$w]:pcs`
- Out `correlation`: `table<static,region>[$v,$w]:correlation`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `n_modes` | integer | `3` |  |
| `n_pca_modes` | integer | `10` |  |

## Methods

### Canonical correlation analysis with PCA pre-filtering (`cca.pca_prefiltered`)
Reduce each field to its leading principal components; find the pairs of linear combinations of the two PC sets with maximum correlation (canonical correlations) and map them back to spatial patterns.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Hotelling1936 (Hotelling, H. (1936). Relations between two sets of variates. Biometrika, 28(3/4), 321–377.); Bretherton1992 (Bretherton, C. S., Smith, C., & Wallace, J. M. (1992). An intercomparison of methods for finding coupled patterns in climate data. Journal of Climate, 5(6), 541–560.)
- Implementations: `python:xeofs.cross.CCA`, `python:sklearn.cross_decomposition.CCA`, `r:stats::cancor`
- Validation sources: cross_implementation: canonical correlations from xeofs versus R stats::cancor on the same retained PCs
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
