---
name: hydro-drought-spi
description: Teaches agents to compute and visualize drought indices including SPI, SPEI, and PDSI from local and external data sources.
version: 1.0.0
author: HydroClaw Ecosystem
license: MIT
tags: [Hydrology, Drought, SPI, SPEI, PDSI, Climatology, Indices]
dependencies: ["xarray", "pandas", "scipy", "numpy", "matplotlib", "cartopy", "climate_indices"]
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: drought.index.spi (hydro-spi-computation, hydro-r-spei). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

# Drought Indices Computation

A skill teaching agents how to compute, analyze, and visualize standard drought indices (SPI, SPEI, PDSI).

## When to use this skill

**Use this skill when:**
- Calculating the Standardized Precipitation Index (SPI) at various timescales (e.g., 1, 3, 6, 12, 24 months).
- Calculating the Standardized Precipitation-Evapotranspiration Index (SPEI) using temperature-based PET.
- Working with the Palmer Drought Severity Index (PDSI).
- Visualizing drought timelines and generating spatial drought maps.

## Data Inputs

Agents must aggregate daily to monthly totals for drought index computation, handling both local and external sources.

```python
import pandas as pd
import xarray as xr

# Local: Monthly precipitation from CSV
# If daily, aggregate to monthly
daily_station = pd.read_csv("data/daily_precip.csv", parse_dates=["date"], index_col="date")
monthly_station = daily_station.resample('ME').sum()

# Local: NetCDF gridded data
daily_grid = xr.open_dataset("data/grid_precip.nc")
monthly_grid = daily_grid.resample(time='ME').sum()

# External data fetching concepts:
# - NOAA CDO (Climate Data Online) API for station data
# - CHIRPS monthly datasets from UCSB
```

## Standardized Precipitation Index (SPI)

Implement SPI computation by fitting a Gamma distribution per calendar month.

```python
import numpy as np
import pandas as pd
import xarray as xr
from scipy.stats import gamma, norm

def compute_spi(monthly_precip, scale=3):
    """
    Compute SPI for a given timescale (e.g., 1, 3, 6, 12, 24 months).
    Works on pandas Series point data. Can be extended to xarray DataArray.
    """
    # Rolling sum for the given timescale
    rolling_precip = monthly_precip.rolling(window=scale).sum().dropna()
    
    spi = pd.Series(index=rolling_precip.index, dtype=float)
    
    # Fit distribution per calendar month (1 to 12)
    for month in range(1, 13):
        month_data = rolling_precip[rolling_precip.index.month == month]
        if len(month_data) == 0:
            continue
            
        # Handle zero-precipitation months (mixed distribution)
        zeros = month_data == 0
        p_zero = zeros.sum() / len(month_data)
        non_zero_data = month_data[~zeros]
        
        if len(non_zero_data) > 0:
            # Fit Gamma distribution (MLE)
            fit_alpha, fit_loc, fit_beta = gamma.fit(non_zero_data, floc=0)
            
            # CDF computation
            cdf = np.zeros_like(month_data, dtype=float)
            cdf[zeros] = p_zero
            cdf[~zeros] = p_zero + (1 - p_zero) * gamma.cdf(non_zero_data, fit_alpha, scale=fit_beta)
            
            # Transform to standard normal
            z_scores = norm.ppf(cdf)
            
            # Cap extreme values to avoid inf
            z_scores = np.clip(z_scores, -3.0, 3.0)
            spi.loc[month_data.index] = z_scores
            
    return spi

# Drought classifications:
# Extreme Dry: SPI < -2
# Severe: -2 to -1.5
# Moderate: -1.5 to -1
# Near Normal: -1 to 1
```

## Standardized Precipitation-Evapotranspiration Index (SPEI)

Compute PET and climate water balance before fitting the log-logistic distribution.

```python
from scipy.stats import fisk

def compute_spei(monthly_precip, monthly_temp, lat, scale=3):
    # Compute PET using Thornthwaite or Hargreaves method (temperature-based)
    # (Simplified representation here)
    pet = compute_thornthwaite_pet(monthly_temp, lat)
    
    # Climate water balance
    d = monthly_precip - pet
    rolling_d = d.rolling(window=scale).sum().dropna()
    
    spei = pd.Series(index=rolling_d.index, dtype=float)
    
    # Fit log-logistic distribution (fisk in scipy) to D
    for month in range(1, 13):
        month_data = rolling_d[rolling_d.index.month == month]
        if len(month_data) > 0:
            # Fit fisk distribution
            c, loc, scale_param = fisk.fit(month_data)
            cdf = fisk.cdf(month_data, c, loc=loc, scale=scale_param)
            
            # Transform to standard normal
            z_scores = norm.ppf(cdf)
            spei.loc[month_data.index] = np.clip(z_scores, -3.0, 3.0)
            
    return spei
```

## Palmer Drought Severity Index (PDSI)

The PDSI is a complex meteorological drought index based on a soil water balance equation. 

Agents should recommend using the `climate_indices` Python package for PDSI rather than implementing from scratch.

```python
from climate_indices import indices
import numpy as np

# Example usage assuming appropriate data preparation
# pdsi_values = indices.pdsi(
#     precip_time_series,
#     pet_time_series,
#     available_water_capacity,
#     data_start_year,
#     calibration_start_year,
#     calibration_end_year
# )
```

## Output & Visualization

Generate visualizations for both timelines and spatial maps. Save intermediate and final outputs to `Analysis/Metrics/` as NetCDF when applicable.

```python
import matplotlib.pyplot as plt
import cartopy.crs as ccrs
import cartopy.feature as cfeature

def plot_spi_timeline(spi_series):
    plt.figure(figsize=(12, 5))
    
    # Color-fill positive/negative
    plt.fill_between(spi_series.index, spi_series, 0, where=(spi_series >= 0), facecolor='blue', alpha=0.5, interpolate=True)
    plt.fill_between(spi_series.index, spi_series, 0, where=(spi_series < 0), facecolor='red', alpha=0.5, interpolate=True)
    
    plt.plot(spi_series.index, spi_series, color='black', linewidth=0.5)
    plt.axhline(0, color='black', linewidth=1)
    
    # Classification lines
    plt.axhline(-1, color='orange', linestyle='--', linewidth=0.8)
    plt.axhline(-2, color='red', linestyle='--', linewidth=0.8)
    
    plt.title("SPI Timeline")
    plt.xlabel("Time")
    plt.ylabel("SPI")
    plt.savefig("Analysis/Metrics/spi_timeline.png")
    plt.close()

def plot_spi_map(spi_grid, date_str):
    # Assuming spi_grid is an xarray DataArray
    fig = plt.figure(figsize=(10, 8))
    ax = plt.axes(projection=ccrs.PlateCarree())
    ax.add_feature(cfeature.COASTLINE)
    ax.add_feature(cfeature.BORDERS)
    
    # Plot data
    spi_slice = spi_grid.sel(time=date_str)
    spi_slice.plot(ax=ax, transform=ccrs.PlateCarree(), cmap='RdBu', vmin=-3, vmax=3)
    
    plt.title(f"Spatial SPI - {date_str}")
    plt.savefig("Analysis/Metrics/spi_map.png")
    plt.close()
    
# Save arrays
# spi_grid.to_netcdf("Analysis/Metrics/spi_results.nc")
```

## Agent Best Practices

1. **Baseline Requirement:** A minimum 30-year baseline is required for robust distribution fitting.
2. **Missing Data:** Handle missing data (NaN) before fitting. Warn the user if >10% of the data is missing.
3. **Data Preference:** When user provides local data, use it directly. When not available, fetch external via hydro-data endpoint.
4. **Reproducibility:** Always save intermediate outputs (monthly anomalies, fitted params, SPI/SPEI arrays) to the `Analysis/Metrics/` directory.
