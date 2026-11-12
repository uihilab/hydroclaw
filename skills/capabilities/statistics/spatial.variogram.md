---
name: spatial.variogram
description: Empirical variogram and fitted variogram model (Statistics).
---

# Empirical variogram and fitted variogram model

`spatial.variogram` · Statistics · Variograms, spatial interpolation and spatial autocorrelation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,stations>[$v]`
- In `sites`: `geometry<static,stations>[] (optional)`
- Out `fit`: `model<static,stations>[$v]:parameters`
- Out `file`: `table<static,stations>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `model` | string (spherical, exponential, gaussian, matern) | `"spherical"` |  |
| `n_lags` | integer | `15` |  |
| `max_lag` | number |  |  |
| `estimator` | string (matheron, cressie) | `"matheron"` |  |

## Methods

### Matheron empirical variogram with weighted least-squares model fit (`variogram.matheron`)
For distance-lag bins, the semivariance is half the mean squared difference of all pairs in the bin; fit the chosen model (spherical, exponential, Gaussian or Matern) nugget, sill and range by weighted least squares with weights N_h/h^2.
- Assumes Values are spatially autocorrelated, so neighbours carry information: checked by `spatial.autocorrelation`
- References: Matheron1963 (Matheron, G. (1963). Principles of geostatistics. Economic Geology, 58(8), 1246–1266.); Cressie1993 (Cressie, N. A. C. (1993). Statistics for spatial data (Rev. ed.). Wiley.); Pebesma2004 (Pebesma, E. J. (2004). Multivariable geostatistics in S: The gstat package. Computers & Geosciences, 30(7), 683–691.)
- Implementations: `r:gstat::fit.variogram`, `python:skgstat.Variogram`
- Validation sources: package_tests: gstat meuse zinc variogram example (sp::meuse); cross_implementation: gstat versus scikit-gstat on meuse log-zinc
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Cressie-Hawkins robust variogram estimator (`variogram.cressie_hawkins`)
Replace the squared differences by the fourth power of the mean square-root absolute differences in each lag bin, with a bias correction, to reduce the influence of outliers; fit the model as for the Matheron estimator.
- Assumes Values are spatially autocorrelated, so neighbours carry information: checked by `spatial.autocorrelation`
- References: CressieHawkins1980 (Cressie, N., & Hawkins, D. M. (1980). Robust estimation of the variogram: I. Journal of the International Association for Mathematical Geology, 12(2), 115–125.); Malicke2022 (Mälicke, M. (2022). SciKit-GStat 1.0: A SciPy-flavored geostatistical variogram estimation toolbox written in Python. Geoscientific Model Development, 15(6), 2505–2532.)
- Implementations: `r:gstat::variogram`, `python:skgstat.Variogram`
- Validation sources: cross_implementation: gstat cressie=TRUE versus scikit-gstat estimator='cressie'
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Values are spatially autocorrelated, so neighbours carry information: checked by `spatial.autocorrelation`

## Where its data come from and go
- Fed by: dataset `study-scope`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 24 analyses that take any series.
