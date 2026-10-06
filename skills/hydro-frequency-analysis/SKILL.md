---
name: hydro-frequency-analysis
description: Perform extreme value analysis by fitting Generalized Extreme Value (GEV) distributions to block maxima.
version: 1.0

inputs:
  - id: time_series
    label: Daily Time Series
    type: file
    required: true
    formats: [NetCDF, CSV]
    description: Daily precipitation or streamflow time series data

outputs:
  - id: return_levels
    label: Return Levels Table
    path: Analysis/outputs/
    format: CSV
    description: Calculated return levels and 95% confidence intervals
  - id: weibull_plot
    label: Weibull Plot
    path: Figures/
    format: PNG
    description: Plot of empirical Weibull positions and fitted GEV curve

creates_directories:
  - Analysis/outputs/
  - Figures/

requires:
  skills: []
  packages: [numpy, pandas, scipy, matplotlib]
  credentials: []
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: frequency.flood.annual (hydro-flood-frequency LP3, hydro-r-lmom-ffa GEV/L-moments) and figure.frequency. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill performs extreme value analysis by extracting block maxima from daily time series, fitting a Generalized Extreme Value (GEV) distribution, and utilizing non-parametric block bootstrapping for confidence intervals.

### What you need before running this skill
1. Daily time series data (precipitation or streamflow) with at least 10 years of record
2. Installed Python packages: numpy, pandas, scipy, matplotlib

### What this skill produces
- Return levels table with confidence intervals, located in Analysis/outputs/ (CSV)
- Empirical Weibull plotting positions figure, located in Figures/ (PNG)

### Directory structure created
```
Analysis/
  outputs/
Figures/
```

### Passing output to the next skill
Review the generated CSV in Analysis/outputs/ and PNG in Figures/.

# Frequency Analysis (GEV)

A skill for extreme value analysis, fitting Generalized Extreme Value (GEV) distributions to block maxima extracted from precipitation or streamflow time series. It utilizes non-parametric block bootstrapping for confidence intervals.

## When to use this skill

**Use this skill when:**
- Estimating return levels (e.g., 100-year flood or 50-year storm) from daily time series.
- Computing empirical Weibull plotting positions.
- Generating return level tables and saving plots.
- Conducting extreme frequency analysis on pandas Series or xarray DataArrays.

## Core Implementation

### Block Maxima and GEV Fitting

Extract block maxima (annual maxima) and fit a GEV distribution using `scipy.stats.genextreme`.

```python
import numpy as np
import pandas as pd
from scipy.stats import genextreme
import matplotlib.pyplot as plt

def fit_gev(series: pd.Series):
    """Fit GEV to annual block maxima of a daily time series."""
    # Extract annual maxima
    annual_max = series.resample('YE').max().dropna()
    
    if len(annual_max) < 10:
        raise ValueError("Insufficient data for GEV fitting (need >= 10 years).")

    # Fit GEV distribution
    shape, loc, scale = genextreme.fit(annual_max.values)
    return annual_max, shape, loc, scale

def return_levels(shape, loc, scale, return_periods=[2, 5, 10, 25, 50, 100]):
    """Calculate return levels for specified return periods."""
    levels = []
    for T in return_periods:
        p = 1.0 - (1.0 / T)
        level = genextreme.ppf(p, shape, loc=loc, scale=scale)
        levels.append({'Return Period (Years)': T, 'Return Level': level})
    return pd.DataFrame(levels)
```

### 500-Iteration Block Bootstrap

Generate confidence intervals using a non-parametric bootstrap.

```python
def bootstrap_gev(annual_max: pd.Series, iterations: int = 500, return_periods=[2, 5, 10, 25, 50, 100]):
    """500-iteration non-parametric block bootstrap for GEV confidence intervals."""
    n = len(annual_max)
    results = {T: [] for T in return_periods}
    
    for _ in range(iterations):
        sample = np.random.choice(annual_max.values, size=n, replace=True)
        try:
            shape_bs, loc_bs, scale_bs = genextreme.fit(sample)
            for T in return_periods:
                p = 1.0 - (1.0 / T)
                level = genextreme.ppf(p, shape_bs, loc=loc_bs, scale=scale_bs)
                results[T].append(level)
        except Exception:
            continue
            
    ci_table = []
    for T in return_periods:
        levels = np.array(results[T])
        ci_table.append({
            'Return Period (Years)': T,
            'Lower 95% CI': np.percentile(levels, 2.5),
            'Upper 95% CI': np.percentile(levels, 97.5)
        })
    return pd.DataFrame(ci_table)
```

### Weibull Plotting Positions

```python
def plot_return_levels(annual_max: pd.Series, shape, loc, scale, filename="Figures/weibull_plot.png"):
    """Plot empirical Weibull positions and fitted GEV curve."""
    sorted_max = np.sort(annual_max.values)[::-1]
    n = len(sorted_max)
    
    # Weibull plotting positions
    ranks = np.arange(1, n + 1)
    return_periods_emp = (n + 1) / ranks
    
    # Theoretical curve
    T_theory = np.logspace(np.log10(1.1), np.log10(100), 100)
    p_theory = 1.0 - (1.0 / T_theory)
    level_theory = genextreme.ppf(p_theory, shape, loc=loc, scale=scale)
    
    plt.figure(figsize=(8, 5))
    plt.semilogx(return_periods_emp, sorted_max, 'ko', label='Empirical (Weibull)')
    plt.semilogx(T_theory, level_theory, 'b-', label='GEV Fit')
    plt.xlabel('Return Period (Years)')
    plt.ylabel('Return Level')
    plt.legend()
    plt.grid(True, which="both", ls="--")
    
    import os
    os.makedirs(os.path.dirname(filename), exist_ok=True)
    plt.savefig(filename)
    plt.close()
```

## Outputs

- A return level table CSV with calculated return levels and 95% confidence intervals.
- A Weibull plot saved to the `Figures/` directory.
