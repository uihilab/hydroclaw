---
name: multivariate.eof
description: Empirical orthogonal functions (EOF/PCA) with optional rotation (Statistics).
---

# Empirical orthogonal functions (EOF/PCA) with optional rotation

`multivariate.eof` · Statistics · Modes of variability (EOF, MCA, CCA) and clustering. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<$t,grid>[$v]`
- Out `eofs`: `grid<static,grid>[$v]:eofs`
- Out `pcs`: `series<$t,region>[$v]:pcs`
- Out `variance`: `table<static,region>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `n_modes` | integer | `10` |  |
| `weights` | string (none, sqrt_coslat) | `"sqrt_coslat"` |  |
| `standardize` | boolean | `false` |  |
| `rotation` | string (none, varimax, promax) | `"none"` |  |

## Methods

### EOF analysis by singular value decomposition (`eof.svd`)
Remove the time mean at each cell (input normally anomalies), weight by the square root of cos(latitude), and take the SVD of the time-by-space matrix; EOFs are spatial singular vectors, PCs the projections, and explained variance the normalized squared singular values; modes whose eigenvalue sampling errors (North et al. rule of thumb) overlap a neighbour are flagged as degenerate.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: North1982 (North, G. R., Bell, T. L., Cahalan, R. F., & Moeng, F. J. (1982). Sampling errors in the estimation of empirical orthogonal functions. Monthly Weather Review, 110(7), 699–706.); Hannachi2007 (Hannachi, A., Jolliffe, I. T., & Stephenson, D. B. (2007). Empirical orthogonal functions and related techniques in atmospheric science: A review. International Journal of Climatology, 27(9), 1119–1152.)
- Implementations: `python:xeofs.single.EOF`, `python:eofs.xarray.Eof`, `r:stats::prcomp`
- Validation sources: cross_implementation: xeofs versus eofs on the same weighted anomalies (modes equal up to sign)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Rotated EOFs (varimax or promax) (`eof.rotated`)
Compute the leading EOFs as in the unrotated analysis, scale loadings by the square roots of their eigenvalues, and rotate the retained subset with the varimax (orthogonal) or promax (oblique) criterion to obtain simpler, more localized patterns; report rotated variance fractions.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Kaiser1958 (Kaiser, H. F. (1958). The varimax criterion for analytic rotation in factor analysis. Psychometrika, 23(3), 187–200.); Richman1986 (Richman, M. B. (1986). Rotation of principal components. Journal of Climatology, 6(3), 293–335.)
- Implementations: `python:xeofs.single.EOFRotator`, `r:stats::varimax`
- Validation sources: cross_implementation: xeofs EOFRotator (varimax) versus R stats::varimax on the same scaled loadings
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
