---
name: hydro-precip-evaluation
description: Teaches agents how to perform climatological precipitation evaluation including data ingestion, bias correction, frequency analysis, and spatial performance metrics.
version: 1.0.0
author: HydroClaw Ecosystem
license: MIT
tags: [Hydrology, Precipitation, Climatology, Evaluation, Bias Correction, Frequency Analysis, Data Ingestion]
dependencies: ["xarray", "dask", "netCDF4", "zarr", "scipy", "numpy", "pandas", "matplotlib", "cdsapi", "xesmf"]
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: stats.model_skill (py-hydroeval, r-hydrogof) after fetching each product. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

# Precipitation Evaluation and Climatology

A specialized skill teaching agents how to perform climatological precipitation evaluation. This covers data ingestion from both local and external sources, multiple bias correction methods, L-moment frequency analysis, and spatial performance evaluation.

## When to use this skill

**Use this skill when:**
- Ingesting and unifying precipitation datasets from local files (NetCDF, CSV, Zarr) and external APIs (CHIRPS, ERA5, PRISM).
- Correcting biases in raw precipitation data using linear scaling, LOCI, or quantile mapping.
- Performing extreme value frequency analysis (GEV, Log-Pearson Type III) to generate intensity-duration-frequency (IDF) curves.
- Computing spatial performance metrics for wet-day detection and overall precipitation fields.

## Data Ingestion

Agents must handle both local and external data sources. When local data is available, prefer it over fetching external data -- only fetch if a local scan returns nothing.

```python
import xarray as xr
import pandas as pd
import cdsapi
import urllib.request
from ftplib import FTP

# Local: NetCDF with dask chunks
local_grid = xr.open_mfdataset("data/local_precip_*.nc", chunks={"time": 30, "lat": 100, "lon": 100})

# Local: CSV station data
station_data = pd.read_csv("data/station_precip.csv", parse_dates=["date"], index_col="date")

# External: ERA5 via CDS API
def download_era5():
    c = cdsapi.Client()
    c.retrieve(
        'reanalysis-era5-single-levels',
        {
            'product_type': 'reanalysis',
            'variable': 'total_precipitation',
            'year': '2020',
            'month': '01',
            'day': '01',
            'time': '12:00',
            'format': 'netcdf',
        },
        'era5_precip.nc')

# External: CHIRPS data from UCSB server
def download_chirps():
    ftp = FTP('ftp.chg.ucsb.edu')
    ftp.login()
    ftp.cwd('/pub/org/chg/products/CHIRPS-2.0/')
    # Add download logic here
    ftp.quit()

# External: PRISM data via HTTP
def download_prism():
    url = "https://prism.oregonstate.edu/recent/data.zip"
    urllib.request.urlretrieve(url, "prism_data.zip")

# Spatial Grid Unification (Regridding)
# Method 1: Using xarray .interp()
unified_grid = external_grid.interp(lat=local_grid.lat, lon=local_grid.lon, method="linear")

# Method 2: Using xesmf for advanced regridding
import xesmf as xe
regridder = xe.Regridder(local_grid, external_grid, 'bilinear')
local_regridded = regridder(local_grid)
```

## Bias Correction

Implement these three methods to correct raw precipitation data.

```python
import numpy as np
from scipy.stats.mstats import mquantiles
from sklearn.preprocessing import QuantileTransformer

# 1. Linear Scaling
def linear_scaling(raw_precip, obs_precip):
    mean_obs = np.nanmean(obs_precip)
    mean_raw = np.nanmean(raw_precip)
    return raw_precip * (mean_obs / mean_raw)

# 2. LOCI (Local Intensity Correction)
def loci_correction(raw_precip, obs_precip, threshold=1.0):
    obs_wet = obs_precip[obs_precip >= threshold]
    raw_wet = raw_precip[raw_precip >= threshold]
    
    if len(raw_wet) == 0 or len(obs_wet) == 0:
        return raw_precip
        
    scaling_factor = np.nanmean(obs_wet) / np.nanmean(raw_wet)
    corrected = np.where(raw_precip >= threshold, raw_precip * scaling_factor, 0)
    return corrected

# 3. Quantile Mapping
def quantile_mapping(raw_precip, obs_precip):
    qt = QuantileTransformer(n_quantiles=1000, random_state=0)
    # Reshape for scikit-learn
    obs_reshaped = obs_precip.reshape(-1, 1)
    raw_reshaped = raw_precip.reshape(-1, 1)
    
    qt.fit(obs_reshaped)
    corrected = qt.transform(raw_reshaped)
    return corrected.flatten()
```

## Frequency Analysis (L-moments & IDF)

Compute annual maxima and fit distributions to estimate return periods.

```python
import numpy as np
import matplotlib.pyplot as plt
from scipy.stats import genextreme, pearson3

def frequency_analysis(daily_precip):
    # Compute annual maxima series
    annual_maxima = daily_precip.resample('YE').max().dropna()
    
    # Fit GEV distribution
    gev_params = genextreme.fit(annual_maxima)
    
    # Fit Log-Pearson Type III
    # log transform data first
    log_maxima = np.log10(annual_maxima)
    lp3_params = pearson3.fit(log_maxima)
    
    # Compute return periods: T = 1 / (1 - F(x))
    # Exceedance probabilities
    p = np.array([0.5, 0.2, 0.1, 0.04, 0.02, 0.01]) # 2, 5, 10, 25, 50, 100 year
    return_periods = 1 / p
    
    # Quantiles for GEV
    gev_quantiles = genextreme.isf(p, *gev_params)
    
    # Plotting IDF
    plt.figure(figsize=(10, 6))
    plt.plot(return_periods, gev_quantiles, marker='o', label='GEV Fit')
    plt.xscale('log')
    plt.xlabel('Return Period (Years)')
    plt.ylabel('Precipitation Intensity')
    plt.title('Frequency Analysis - IDF Curve')
    plt.legend()
    plt.grid(True, which="both", ls="--")
    plt.savefig("Data/idf_curve.png")
    plt.close()
    
    return return_periods, gev_quantiles
```

## Performance Metrics

Evaluate spatial fields and wet-day detection. Handle NaN masking correctly.

```python
import numpy as np

def compute_metrics(obs, sim, threshold=1.0):
    # NaN masking
    mask = ~np.isnan(obs) & ~np.isnan(sim)
    obs_valid = obs[mask]
    sim_valid = sim[mask]
    
    # Continuous Metrics
    error = sim_valid - obs_valid
    rmse = np.sqrt(np.mean(error**2))
    bias = np.mean(error)
    correlation = np.corrcoef(obs_valid, sim_valid)[0, 1]
    
    # Categorical Metrics (Wet-day detection)
    hits = np.sum((sim_valid >= threshold) & (obs_valid >= threshold))
    misses = np.sum((sim_valid < threshold) & (obs_valid >= threshold))
    false_alarms = np.sum((sim_valid >= threshold) & (obs_valid < threshold))
    
    pod = hits / (hits + misses) if (hits + misses) > 0 else np.nan
    far = false_alarms / (hits + false_alarms) if (hits + false_alarms) > 0 else np.nan
    csi = hits / (hits + misses + false_alarms) if (hits + misses + false_alarms) > 0 else np.nan
    
    return {
        'RMSE': rmse, 'Bias': bias, 'Correlation': correlation,
        'POD': pod, 'FAR': far, 'CSI': csi
    }
```

## Agent Best Practices

1. **Dask Chunks:** Always use dask chunks for large spatial files.
2. **Coordinate Validation:** Validate coordinate reference systems match before computing metrics.
3. **Data Saving:** Save all outputs to the `Data/` directory with descriptive names.
4. **Data Preference:** When local data is available, prefer it over fetching external data. Only fetch if a local scan returns nothing.
