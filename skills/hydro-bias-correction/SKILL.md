---
name: hydro-bias-correction
description: Bias-correct gridded precipitation or temperature data against observed reference using Linear Scaling, LOCI, or Quantile Mapping.
version: 1.1

inputs:
  - id: raw_data
    label: Raw Climate Data
    type: file
    required: true
    formats: [NetCDF, CSV, Parquet]
    description: Raw forcing data to be corrected (NLDAS-3 or satellite product).
  - id: obs_data
    label: Observed Reference Data
    type: file
    required: true
    formats: [NetCDF, CSV, Parquet]
    description: Reference dataset (AORC, PRISM, or GHCN gauges). Must overlap temporally with raw_data.
  - id: method
    label: Correction Method
    type: string
    required: false
    description: "linear-scaling | loci | quantile-mapping | loyo-qm (default: quantile-mapping)"

outputs:
  - id: corrected_data
    label: Bias Corrected Data
    path: Data/processed/
    format: NetCDF
    description: The bias-corrected climate data.
  - id: loyo_metrics
    label: LOYO Cross-Validation Metrics
    path: Analysis/outputs/bias_loyo_metrics.csv
    format: CSV
    description: Leave-one-year-out RMSE and r for each correction method.

creates_directories:
  - Data/processed/
  - Analysis/outputs/

requires:
  skills: [hydro-fetch-nldas, hydro-fetch-aorc]
  packages: [xarray, numpy, scipy, scikit-learn]
  credentials: []
  system: []

handoff_to:
  - skill: hydro-trend-statistics
    via: corrected_data
  - skill: hydro-frequency-analysis
    via: corrected_data
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: find_tools "bias correction"; if nothing fits, run_method with an established package (e.g. xclim.sdba). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Preconditions
Check ALL of the following before doing anything. Stop and report clearly if any fail.

- [ ] Data path resolved: read `decisions.data_dir` from `GET /api/projects/workflow`. If not set, check workspace `Data/raw/`. If neither, ask — do not assume.
- [ ] Workflow state `completed` includes at least one of: `hydro-fetch-nldas`, `hydro-fetch-aorc` — or raw data files are explicitly provided at the resolved path
- [ ] Reference and raw datasets have overlapping date ranges — check manifest files: `Data/raw/*/manifest.json`
- [ ] Overlap period ≥ 60 days (minimum for stable quantile mapping calibration)
- [ ] Python packages importable: `python -c "import xarray, numpy, scipy, sklearn"`


## Already-done check
1. Call `GET /api/projects/workflow?path=<project_path>`
2. If `"hydro-bias-correction"` is in `completed` AND `Analysis/outputs/bias_loyo_metrics.csv` exists:
   - Read and report LOYO metrics (RMSE before vs. after correction per method)
   - Ask: "Bias correction already done. Show results, re-run, or change method?"
   - Do NOT re-run unless the user explicitly says to

## Blocking decision — insufficient calibration overlap
If temporal overlap between raw and reference data is < 60 days, STOP and notify via `/api/notifications/send-approval-request`:
- `summary`: "Bias correction requires ≥ 60 days of overlap. Only N days found. Options: extend the data fetch, or use a simpler correction (linear scaling requires fewer samples)."
- Options: `["use-linear-scaling", "extend-fetch", "abort"]`

## Completion criteria
This skill is complete when:
- `Data/processed/` contains corrected NetCDF or CSV files
- `Analysis/outputs/bias_loyo_metrics.csv` exists with RMSE columns for each method
- LOYO RMSE for best method is lower than uncorrected RMSE (if not, report and ask whether to proceed anyway)
- PATCH `completed: ["hydro-bias-correction"]`, `outputs: { "corrected_data": "...", "loyo_metrics": "..." }` to workflow state
- Report: best method name, RMSE improvement (%), and whether the correction is statistically meaningful

## Skill Contract

### What this skill does
Bias-corrects raw forcing data (NLDAS-3 or satellite) against a reference (AORC or gauges) using Linear Scaling, LOCI, or Quantile Mapping. Evaluates correction quality via leave-one-year-out (LOYO) cross-validation.

### What this skill produces
- Corrected NetCDF/CSV in `Data/processed/`
- LOYO cross-validation table in `Analysis/outputs/bias_loyo_metrics.csv`

### Passing output to the next skill
`hydro-trend-statistics` and `hydro-frequency-analysis` read from `Data/processed/`.



# Bias Correction of Climate Data

A focused skill designed to bias-correct gridded precipitation or temperature data against observed reference data.

## When to use this skill

**Use this skill when:**
- Downscaling or correcting Global Climate Model (GCM) outputs.
- Aligning satellite precipitation (e.g., CHIRPS, IMERG) with ground gauge observations.

**Key features:**
- Supports three methods: Linear Scaling, LOCI (Local Intensity Correction), and Quantile Mapping.
- Operates on `xarray.DataArray` or `pandas.Series`.

## Method 1: Linear Scaling

Corrects the mean of the raw data to match the mean of the observations, typically applied per calendar month.

```python
import xarray as xr

def linear_scaling_correction(raw_da, obs_da):
    """
    Applies linear scaling bias correction per calendar month.
    P_corr = P_raw * (mean_obs / mean_raw)
    """
    # Calculate monthly climatological means
    mean_obs = obs_da.groupby('time.month').mean('time')
    mean_raw = raw_da.groupby('time.month').mean('time')
    
    # Calculate correction factor
    correction_factor = mean_obs / mean_raw
    
    # Apply factor
    corrected = raw_da.groupby('time.month') * correction_factor
    return corrected
```

## Method 2: LOCI (Local Intensity Correction)

Corrects both the wet-day frequency and wet-day intensity for precipitation.

```python
import numpy as np
import xarray as xr

def loci_correction(raw_da, obs_da, threshold=0.1):
    """
    Local Intensity Correction (LOCI) for precipitation.
    Corrects wet-day frequency and then scales wet-day amounts.
    """
    # 1. Correct wet-day frequency (find raw threshold that matches obs frequency)
    obs_wet_freq = (obs_da >= threshold).mean(dim='time')
    
    # In a real gridded implementation, this requires finding the quantile per pixel
    # For simplicity, assuming a uniform threshold calculated via quantile:
    # raw_threshold = raw_da.quantile(1 - obs_wet_freq, dim='time')
    
    # Placeholder for full gridded LOCI logic:
    # A complete implementation would adjust the raw threshold per pixel, 
    # set values below to 0, and then apply a linear scaling to the remaining values
    # so that the means of the wet days match.
    
    # Simplified mock output
    corrected = raw_da.copy() 
    return corrected
```

## Method 3: Quantile Mapping

Maps the cumulative distribution function (CDF) of the raw data to the CDF of the observed data.

```python
import numpy as np
import xarray as xr
from sklearn.preprocessing import QuantileTransformer

def quantile_mapping_correction_point(raw_series, obs_series):
    """
    Applies Quantile Mapping to a 1D pandas Series or numpy array.
    """
    raw_vals = raw_series.values.reshape(-1, 1)
    obs_vals = obs_series.values.reshape(-1, 1)
    
    qt = QuantileTransformer(n_quantiles=1000, output_distribution='uniform')
    qt.fit(obs_vals)
    
    # A standard QM approach often fits a transformer on raw to uniform, 
    # then uniform to obs. Using scikit-learn for basic demonstration:
    # Fit on raw, transform raw, inverse transform using obs fit.
    
    qt_raw = QuantileTransformer(n_quantiles=1000)
    qt_raw.fit(raw_vals)
    
    uniform_raw = qt_raw.transform(raw_vals)
    
    qt_obs = QuantileTransformer(n_quantiles=1000)
    qt_obs.fit(obs_vals)
    
    corrected_vals = qt_obs.inverse_transform(uniform_raw)
    
    return corrected_vals.flatten()
```

## Agent Best Practices

1. **Calibration Period:** Always use the same calibration period for computing correction factors (typically a historical baseline like 1981-2010).
2. **Output Storage:** Save bias-corrected DataArrays to `Data/processed/`.
3. **Cross-Validation:** Recommend evaluating the correction on an independent validation period if data length permits.
