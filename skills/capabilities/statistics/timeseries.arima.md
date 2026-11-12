---
name: timeseries.arima
description: ARIMA/SARIMA fit and forecast (Statistics).
---

# ARIMA/SARIMA fit and forecast

`timeseries.arima` · Statistics · Time-series models, smoothing and decomposition. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `forecast`: `series<$t,$s>[$v]:prediction`
- Out `ensemble`: `series<$t,$s>[$v]:ensemble`
- Out `fit`: `model<static,$s>[$v]:parameters`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `order` | integer[] |  | (p, d, q); selected automatically when omitted |
| `seasonal_order` | integer[] |  | (P, D, Q, s) |
| `horizon` | integer | `12` |  |
| `holdout` | integer | `0` | Final steps withheld for out-of-sample evaluation |
| `n_paths` | integer | `100` |  |

## Methods

### ARIMA by exact maximum likelihood (Box-Jenkins) (`arima.ml`)
Difference d times to remove non-stationarity; fit the ARMA(p, q) model by exact Gaussian maximum likelihood (state-space Kalman filter); check residuals for whiteness (Ljung-Box); forecast with prediction intervals and simulate n_paths future sample paths.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Box2008 (Box, G. E. P., Jenkins, G. M., & Reinsel, G. C. (2008). Time series analysis: Forecasting and control (4th ed.). Wiley.); SeaboldPerktold2010 (Seabold, S., & Perktold, J. (2010). Statsmodels: Econometric and statistical modeling with Python. In Proceedings of the 9th Python in Science Conference (pp. 92–96).)
- Implementations: `python:statsmodels.tsa.arima.model.ARIMA`, `r:stats::arima`
- Validation sources: cross_implementation: statsmodels ARIMA versus R stats::arima(method='ML') on datasets::lh
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Automatic ARIMA order selection (Hyndman-Khandakar) (`arima.auto`)
Choose d (and seasonal D) by KPSS (and seasonal strength) tests; search over (p, q, P, Q) stepwise from a set of starting models, keeping the model with the lowest AICc; refit and forecast.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: HyndmanKhandakar2008 (Hyndman, R. J., & Khandakar, Y. (2008). Automatic time series forecasting: The forecast package for R. Journal of Statistical Software, 27(3), 1–22.)
- Implementations: `r:forecast::auto.arima`, `python:pmdarima.auto_arima`
- Validation sources: cross_implementation: pmdarima auto_arima (port of auto.arima) versus forecast::auto.arima on AirPassengers
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Seasonal ARIMA by maximum likelihood (`sarima.ml`)
Apply regular and seasonal differencing; fit the multiplicative seasonal ARMA (p, q)x(P, Q)s model by exact maximum likelihood; check residuals; forecast with intervals and simulated paths.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Residuals approximately normal: checked by `stats.normality`
- References: Box2008 (Box, G. E. P., Jenkins, G. M., & Reinsel, G. C. (2008). Time series analysis: Forecasting and control (4th ed.). Wiley.)
- Implementations: `python:statsmodels.tsa.statespace.sarimax.SARIMAX`, `r:stats::arima`
- Validation sources: published: Box-Jenkins airline model (0,1,1)x(0,1,1)12 on log AirPassengers: published estimates (theta about -0.40, Theta about -0.56)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- Residuals approximately normal: checked by `stats.normality`

## Checks
- Test the residuals for remaining autocorrelation with `stats.autocorrelation` (Ljung–Box, `acf.ljungbox`).
