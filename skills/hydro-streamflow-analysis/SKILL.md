---
name: hydro-streamflow-analysis
description: Analyzes streamflow time series from USGS NWIS or local CSV discharge records.
version: 1.0

inputs:
  - id: daily_discharge
    label: Daily Discharge Data
    type: file
    required: true
    formats: [NetCDF, CSV]
    description: Daily discharge data (NetCDF or CSV from Data/raw/usgs/).
  - id: domain
    label: Domain Polygon
    type: file
    required: false
    formats: [GeoJSON]
    description: Optional spatial domain.

outputs:
  - id: flow_duration_curve
    label: Flow Duration Curve
    path: Analysis/outputs/streamflow/
    format: CSV
    description: Flow duration curve data.
  - id: baseflow_separated
    label: Baseflow Separation
    path: Analysis/outputs/streamflow/
    format: CSV
    description: Baseflow separation results.
  - id: trend_summary
    label: Trend Summary
    path: Analysis/outputs/streamflow/
    format: CSV
    description: Trend detection summary.

creates_directories:
  - Analysis/outputs/streamflow/
  - Figures/streamflow/

requires:
  skills: [hydro-fetch-usgs]
  packages: [numpy, scipy, pandas, matplotlib, pymannkendall]
  credentials: []
  system: []

handoff_to:
  - skill: hydro-time-series-plots
    via: flow_duration_curve.csv
  - skill: hydro-trend-statistics
    via: trend_summary.csv
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: fetch.streamflow.daily, qaqc.streamflow, baseflow.separation, streamflow.signatures (r-fasstr), lowflow.statistics (r-lfstat). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill performs single-site or multi-site streamflow analysis including flow duration curves, baseflow separation (Lyne-Hollick recursive digital filter), flood frequency analysis (Log-Pearson III), and trend detection.

### What you need before running this skill
USGS daily discharge data in Data/raw/usgs/ OR user-supplied CSV with columns [date, discharge_cfs].

### What this skill produces
- Flow duration curve data (flow_duration_curve.csv)
- Baseflow separation results (baseflow_separated.csv)
- Trend detection summary (trend_summary.csv)
Outputs are saved to Analysis/outputs/streamflow/.

### Directory structure created
```
Analysis/
  outputs/
    streamflow/
Figures/
  streamflow/
```

### Passing output to the next skill
The outputs flow_duration_curve.csv and trend_summary.csv can be handed off to hydro-time-series-plots and hydro-trend-statistics respectively.

# Streamflow Analysis Implementation

## Flow Duration Curve
Sort discharge descending, compute exceedance probability P = rank / (N+1), plot on log-scale. Save flow_duration_curve.csv with columns: exceedance_prob, discharge_cfs.

```python
import pandas as pd
import numpy as np
import os

def flow_duration_curve(df):
    """Compute flow duration curve."""
    sorted_q = np.sort(df['discharge_cfs'])[::-1]
    n = len(sorted_q)
    exceedance_prob = np.arange(1, n + 1) / (n + 1)
    
    fdc_df = pd.DataFrame({
        'exceedance_prob': exceedance_prob,
        'discharge_cfs': sorted_q
    })
    
    os.makedirs('Analysis/outputs/streamflow/', exist_ok=True)
    fdc_df.to_csv('Analysis/outputs/streamflow/flow_duration_curve.csv', index=False)
    return fdc_df
```

## Baseflow Separation
Baseflow separation using Lyne-Hollick recursive digital filter.

```python
def lyne_hollick(Q, alpha=0.925):
    Qb = np.zeros_like(Q)
    Qb[0] = Q[0]
    for i in range(1, len(Q)):
        Qb[i] = alpha * Qb[i-1] + (1 - alpha) / 2 * (Q[i] + Q[i-1])
        Qb[i] = min(Qb[i], Q[i])
    return Qb
```

## Flood Frequency
Annual peak flow extraction and Log-Pearson III fitting using scipy.stats.pearson3 on log-transformed values.

```python
from scipy.stats import pearson3

def fit_log_pearson3(series):
    annual_peak = series.resample('YE').max().dropna()
    log_q = np.log10(annual_peak)
    
    # Fit Log-Pearson III
    skew, loc, scale = pearson3.fit(log_q)
    return annual_peak, skew, loc, scale
```
