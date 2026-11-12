---
name: hydro-statistics
description: Statistics: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: statistics
---

# Statistics

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Tools

### Extreme-value analysis: block maxima, peaks over threshold, threshold choice, non-stationary and multivariate extremes
- Quantiles beyond about twice the record length depend mostly on the shape or skew; always show confidence intervals.

- `extremes.block_maxima.return_levels`: Return levels from block maxima (GEV or Gumbel)
- `extremes.pot.return_levels`: Return levels from peaks over threshold (generalized Pareto with Poisson occurrence)
- `extremes.threshold_selection`: Threshold-selection diagnostics for peaks over threshold
- `extremes.nonstationary`: Non-stationary GEV with parameters linked to time or a covariate
- `extremes.multivariate`: Joint extremes of two variables: tail dependence and joint exceedance probabilities

### Distribution fitting, model selection and sample L-moments
- `distribution.fit`: Fit candidate distributions and select by information criterion
- `distribution.lmoments`: Sample L-moments and L-moment ratios

### Regional frequency analysis by the index-flood method (Hosking and Wallis)
- `frequency.regional.discordancy`: Discordancy measure of each site within a region
- `frequency.regional.heterogeneity`: Regional heterogeneity test
- `frequency.regional.distribution_selection`: Goodness of fit of candidate regional distributions (Z statistic)
- `frequency.regional.growth_curve`: Regional growth curve and at-site quantiles by the index-flood method

### Spectral and time-frequency analysis
- Hydroclimate series are red: test `spectral.periodogram`, `spectral.wavelet` and `spectral.coherence` against a red-noise (AR(1)) background; testing against white noise makes every low-frequency bump significant.
- The annual cycle dominates raw spectra: apply `transform.deseasonalize` before `spectral.periodogram` or `spectral.wavelet` looks for interannual signals.

- `spectral.periodogram`: Power spectrum (periodogram, Welch, multitaper, Lomb-Scargle)
- `spectral.wavelet`: Continuous wavelet power spectrum with significance
- `spectral.coherence`: Cross-spectrum and coherence of two series (wavelet or Fourier)

### Modes of variability (EOF, MCA, CCA) and clustering
- `multivariate.eof`: Empirical orthogonal functions (EOF/PCA) with optional rotation
- `multivariate.mca`: Maximum covariance analysis (SVD of the cross-covariance of two fields)
- `multivariate.cca`: Canonical correlation analysis of two fields (with PCA pre-filtering)
- `multivariate.clustering`: Clustering of sites or cells (regionalization)

### Correlation, lagged and causal dependence, copulas
- `dependence.correlation`: Correlation of two series with significance adjusted for autocorrelation
- `dependence.correlation_field`: Correlation map between a gridded field and a series (index)
- `dependence.lagged_correlation`: Cross-correlation function over a range of lags
- `dependence.copula`: Copula fit and selection with joint (AND/OR) return periods
- `dependence.granger`: Directional (causal) dependence between two series

### Time-series models, smoothing and decomposition
- `timeseries.arima`: ARIMA/SARIMA fit and forecast
- `timeseries.smoothing`: Smoothing (LOESS, Savitzky-Golay)
- `timeseries.decomposition`: Decomposition into trend, oscillatory and residual components (MSTL, SSA, EEMD)

### Bootstrap and Monte Carlo uncertainty
- `uncertainty.bootstrap`: Bootstrap confidence intervals for a statistic (iid or block)
- `uncertainty.monte_carlo`: Monte Carlo sampling from a fitted model and propagation to summary intervals

### Hypothesis tests: two-sample, unit root, field significance, quantile regression
- `stats.field_significance`: Field significance of many local tests (false discovery rate)
- `stats.two_sample`: Two-sample tests of location, distribution and spread
- `stats.unit_root`: Unit-root and stationarity tests
- `stats.quantile_regression`: Quantile regression (trends or covariate effects by quantile)

### Variograms, spatial interpolation and spatial autocorrelation
- `spatial.variogram`: Empirical variogram and fitted variogram model
- `spatial.interpolation`: Interpolate station values to a grid (kriging, IDW, Thiessen, splines)
- `spatial.autocorrelation`: Global and local spatial autocorrelation (Moran's I)

### Probabilistic forecast verification
- `stats.probabilistic_skill`: Probabilistic forecast skill (CRPS, Brier score, reliability, rank histogram)
