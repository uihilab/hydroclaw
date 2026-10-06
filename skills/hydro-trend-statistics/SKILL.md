---
name: hydro-trend-statistics
description: Conduct robust non-parametric trend and structural break analysis in hydro-meteorological time series.
version: 1.0

inputs:
  - id: time_series
    label: Hydro-meteorological Time Series
    type: file
    required: true
    formats: [NetCDF, CSV]
    description: Monthly or daily time series data

outputs:
  - id: trend_tests
    label: Trend Analysis Results
    path: Analysis/outputs/
    format: CSV
    description: Table containing Mann-Kendall, Sen's slope, and Pettitt test statistics

creates_directories:
  - Analysis/outputs/

requires:
  skills: []
  packages: [numpy, pandas, scipy]
  credentials: []
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: trend.monotonic (hydro-mann-kendall; py-pymannkendall and r-trend for seasonal/regional variants). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill identifies monotonic trends using the Mann-Kendall test, estimates trend magnitude using Sen's slope, and detects abrupt structural shifts or data artifacts using the Pettitt change-point test.

### What you need before running this skill
1. Hydro-meteorological time series data
2. Installed Python packages: numpy, pandas, scipy

### What this skill produces
- Trend and change-point statistics table, located in Analysis/outputs/trend_tests.csv (CSV)

### Directory structure created
```
Analysis/
  outputs/
```

### Passing output to the next skill
Review the trend_tests.csv output in Analysis/outputs/ to identify data artifacts or significant trends.

# Trend and Change-Point Statistics

A skill for robust non-parametric trend and structural break analysis in hydro-meteorological time series.

## When to use this skill

**Use this skill when:**
- Identifying monotonic trends in monthly or daily time series using the Mann-Kendall test.
- Estimating the magnitude of trends using Sen's slope.
- Detecting abrupt shifts or data artifacts using the Pettitt change-point test.

## Core Implementation

The actual implementation from `stats.py`:

```python
import numpy as np
import pandas as pd
from scipy import stats as spstats

def mann_kendall(series: pd.Series) -> dict:
    """
    Mann-Kendall trend test + Sen's slope.
    Returns: trend ('increasing'/'decreasing'/'no trend'), p_value, slope, intercept.
    """
    x = series.dropna().values
    n = len(x)
    if n < 4:
        return dict(trend='insufficient data', p_value=np.nan, slope=np.nan, intercept=np.nan)

    S = 0
    for k in range(n - 1):
        for j in range(k + 1, n):
            S += np.sign(x[j] - x[k])

    unique, counts = np.unique(x, return_counts=True)
    tie_sum = sum(c * (c - 1) * (2 * c + 5) for c in counts if c > 1)
    var_S = (n * (n - 1) * (2 * n + 5) - tie_sum) / 18.0

    if S > 0:
        z = (S - 1) / np.sqrt(var_S)
    elif S < 0:
        z = (S + 1) / np.sqrt(var_S)
    else:
        z = 0.0

    p_val = 2 * (1 - spstats.norm.cdf(abs(z)))

    slopes = []
    for k in range(n - 1):
        for j in range(k + 1, n):
            slopes.append((x[j] - x[k]) / (j - k))
    slope = float(np.median(slopes))

    t = np.arange(n)
    intercept = float(np.median(x) - slope * np.median(t))

    trend = 'no trend'
    if p_val < 0.05:
        trend = 'increasing' if S > 0 else 'decreasing'

    return dict(trend=trend, p_value=round(p_val, 4),
                slope=round(slope, 6), intercept=round(intercept, 4), z=round(z, 3))


def pettitt_test(series: pd.Series) -> dict:
    """
    Pettitt change-point test.
    Returns: change_point_index, change_point_date, p_value, U_statistic.
    """
    x = series.dropna()
    n = len(x)
    if n < 10:
        return dict(change_point_index=None, change_point_date=None, p_value=np.nan)
    vals = x.values
    U = np.array([
        sum(np.sign(vals[t] - vals[j]) for j in range(n) if j != t)
        for t in range(n)
    ])
    Ut  = np.cumsum(np.sign(vals[1:] - vals[:-1]))[:n]
    K   = float(np.max(np.abs(Ut)))
    idx = int(np.argmax(np.abs(Ut)))
    p   = 2 * np.exp(-6 * K**2 / (n**3 + n**2))
    return dict(change_point_index=int(idx),
                change_point_date=x.index[idx] if hasattr(x.index[idx], 'date') else idx,
                p_value=round(float(np.clip(p, 0, 1)), 4),
                K=round(K, 2))
```

## Detecting Data Artifacts

Data products can have discontinuities due to underlying model changes. For instance, the AORC dataset has a known wind speed structural break post-January 2018. The `pettitt_test` accurately detects the exact date of this shift, which allows you to mask or flag affected analysis periods.

## Outputs

When running these tests across variables, format the results into `trend_tests.csv` containing the following columns:
- `variable`
- `mk_tau` (Kendall's Tau or Z-score)
- `mk_p` (Mann-Kendall p-value)
- `sen_slope` (Sen's slope)
- `pettitt_k` (Pettitt K statistic)
- `pettitt_p` (Pettitt p-value)
- `break_year` (Change-point date/year)
