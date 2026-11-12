---
name: stats.unit_root
description: Unit-root and stationarity tests (Statistics).
---

# Unit-root and stationarity tests

`stats.unit_root` · Statistics · Hypothesis tests: two-sample, unit root, field significance, quantile regression. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<*,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `regression` | string (c, ct) | `"c"` |  |
| `max_lag` | integer |  |  |

## Methods

### Augmented Dickey-Fuller test (`unitroot.adf`)
Regress the differenced series on its lagged level, a constant (and trend) and lagged differences chosen by AIC; the t statistic of the lagged level is compared with Dickey-Fuller (MacKinnon) critical values; rejection indicates no unit root.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- References: DickeyFuller1979 (Dickey, D. A., & Fuller, W. A. (1979). Distribution of the estimators for autoregressive time series with a unit root. Journal of the American Statistical Association, 74(366), 427–431.)
- Implementations: `python:statsmodels.tsa.stattools.adfuller`, `r:tseries::adf.test`
- Validation sources: cross_implementation: statsmodels adfuller versus tseries::adf.test with the same lag order
- Runs: package call `statsmodels.tsa.stattools.adfuller`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly mean flow 1991-2020

### KPSS stationarity test (`unitroot.kpss`)
Regress the series on a constant (and trend); the statistic is the scaled sum of squared partial sums of residuals with a Newey-West long-run variance; rejection indicates non-stationarity (null of level or trend stationarity).
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- References: Kwiatkowski1992 (Kwiatkowski, D., Phillips, P. C. B., Schmidt, P., & Shin, Y. (1992). Testing the null hypothesis of stationarity against the alternative of a unit root. Journal of Econometrics, 54(1–3), 159–178.)
- Implementations: `python:statsmodels.tsa.stattools.kpss`, `r:tseries::kpss.test`
- Validation sources: cross_implementation: statsmodels kpss versus tseries::kpss.test with the same bandwidth
- Runs: package call `statsmodels.tsa.stattools.kpss`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly mean flow 1991-2020

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- At least 20 values: checked by `qaqc.completeness`
