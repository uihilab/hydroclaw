---
name: spatial.interpolation
description: Interpolate station values to a grid (kriging, IDW, Thiessen, splines) (Statistics).
---

# Interpolate station values to a grid (kriging, IDW, Thiessen, splines)

`spatial.interpolation` · Statistics · Variograms, spatial interpolation and spatial autocorrelation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,stations>[$v]`
- In `sites`: `geometry<static,stations>[] (optional)`
- In `variogram`: `model<static,stations>[$v]:parameters (optional)`
- In `drift`: `grid<static,grid>[$w] (optional)`
- In `target`: `grid<*,grid>[] (optional)`
- Out `path`: `grid<$t,grid>[$v]`
- Out `variance`: `grid<$t,grid>[$v]:interval`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (ordinary_kriging, universal_kriging, idw, thiessen, thin_plate_spline) | `"ordinary_kriging"` |  |
| `resolution` | number |  |  |
| `bbox` | number[] |  |  |
| `power` | number | `2` |  |

## Methods

### Ordinary kriging (`kriging.ordinary`)
Fit (or take) a variogram model; at each target cell solve the kriging system for weights of neighbouring stations that sum to one and minimize the estimation variance; return the prediction and kriging variance; validate by leave-one-out cross-validation.
- Assumes Values are spatially autocorrelated, so neighbours carry information: checked by `spatial.autocorrelation`
- References: Cressie1993 (Cressie, N. A. C. (1993). Statistics for spatial data (Rev. ed.). Wiley.); Pebesma2004 (Pebesma, E. J. (2004). Multivariable geostatistics in S: The gstat package. Computers & Geosciences, 30(7), 683–691.)
- Implementations: `python:pykrige.ok.OrdinaryKriging`, `r:gstat::krige`
- Validation sources: package_tests: gstat meuse ordinary kriging example; cross_implementation: pykrige versus gstat::krige with the same fitted variogram
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Universal kriging / kriging with external drift (`kriging.universal`)
Model the mean as a linear function of coordinates or of external drift grids (e.g. elevation); fit the variogram of the residuals; solve the kriging system with unbiasedness constraints for each drift term; return prediction and variance.
- Assumes Values are spatially autocorrelated, so neighbours carry information: checked by `spatial.autocorrelation`
- References: Cressie1993 (Cressie, N. A. C. (1993). Statistics for spatial data (Rev. ed.). Wiley.); Pebesma2004 (Pebesma, E. J. (2004). Multivariable geostatistics in S: The gstat package. Computers & Geosciences, 30(7), 683–691.)
- Implementations: `python:pykrige.uk.UniversalKriging`, `r:gstat::krige`
- Validation sources: cross_implementation: pykrige UniversalKriging (specified drift) versus gstat::krige with the same drift
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Inverse distance weighting (`idw.shepard`)
Estimate each target cell as the weighted mean of station values with weights proportional to distance^-power (power 2 by default), optionally limited to the nearest stations.
- References: Shepard1968 (Shepard, D. (1968). A two-dimensional interpolation function for irregularly-spaced data. In Proceedings of the 1968 23rd ACM National Conference (pp. 517–524).)
- Implementations: `r:gstat::idw`
- Validation sources: check_values: Exact interpolation at stations and weighted-mean checks at equidistant points
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Thiessen (Voronoi) polygons (`thiessen.voronoi`)
Assign each target cell the value of the nearest station (Voronoi tessellation); areal means are station values weighted by polygon area within the domain.
- References: Thiessen1911 (Thiessen, A. H. (1911). Precipitation averages for large areas. Monthly Weather Review, 39(7), 1082–1084.)
- Implementations: `python:scipy.spatial.Voronoi`, `r:sf::st_voronoi`
- Validation sources: cross_implementation: scipy Voronoi versus sf::st_voronoi polygon areas
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Thin-plate smoothing spline (`tps.spline`)
Fit the surface minimizing squared misfit at stations plus a roughness penalty (thin-plate bending energy), with the smoothing parameter by generalized cross-validation; optional covariates enter as linear terms.
- References: Wahba1990 (Wahba, G. (1990). Spline models for observational data. Society for Industrial and Applied Mathematics.)
- Implementations: `r:fields::Tps`, `python:scipy.interpolate.RBFInterpolator`
- Validation sources: cross_implementation: fields::Tps versus scipy RBFInterpolator at the same smoothing
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 31 analyses that take any series.
