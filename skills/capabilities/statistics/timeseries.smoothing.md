---
name: timeseries.smoothing
description: Smoothing (LOESS, Savitzky-Golay) (Statistics).
---

# Smoothing (LOESS, Savitzky-Golay)

`timeseries.smoothing` · Statistics · Time-series models, smoothing and decomposition. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `series<$t,$s>[$v]:prediction`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (loess, savgol) | `"loess"` |  |
| `span` | number | `0.3` |  |
| `window` | integer |  |  |
| `polyorder` | integer | `2` |  |

## Methods

### LOESS (robust locally weighted regression) (`smooth.loess`)
At each time fit a weighted local linear regression to the fraction span of nearest points with tricube weights; repeat with bisquare robustness weights from the residuals to down-weight outliers.
- References: Cleveland1979 (Cleveland, W. S. (1979). Robust locally weighted regression and smoothing scatterplots. Journal of the American Statistical Association, 74(368), 829–836.)
- Implementations: `python:statsmodels.nonparametric.smoothers_lowess.lowess`, `r:stats::lowess`
- Validation sources: cross_implementation: statsmodels lowess versus R stats::lowess (same f and iter)
- Runs: package call `statsmodels.nonparametric.smoothers_lowess.lowess`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly flow 1991-2020

### Savitzky-Golay filter (`smooth.savgol`)
Fit a polynomial of order polyorder by least squares within a moving odd-length window and take its value at the window centre (a fixed convolution), preserving peak height and width better than a moving average.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: SavitzkyGolay1964 (Savitzky, A., & Golay, M. J. E. (1964). Smoothing and differentiation of data by simplified least squares procedures. Analytical Chemistry, 36(8), 1627–1639.)
- Implementations: `python:scipy.signal.savgol_filter`, `r:signal::sgolayfilt`
- Validation sources: check_values: Savitzky and Golay (1964) convolution coefficient tables; scipy savgol_coeffs tests
- Runs: package call `scipy.signal.savgol_filter`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly mean flow 1991-2020, window 13
