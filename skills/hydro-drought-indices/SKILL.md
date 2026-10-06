---
name: hydro-drought-indices
description: Compute standard meteorological and hydrological drought indices including SPI, SPEI, and PDSI.
version: 1.0

inputs:
  - id: precip_data
    label: Precipitation Data
    type: file
    required: true
    formats: [NetCDF, CSV]
    description: Monthly precipitation data
  - id: pet_data
    label: Potential Evapotranspiration Data
    type: file
    required: false
    formats: [NetCDF, CSV]
    description: Monthly PET data (required for SPEI and PDSI)

outputs:
  - id: drought_indices
    label: Computed Drought Indices
    path: Analysis/outputs/
    format: NetCDF
    description: Calculated SPI, SPEI, or PDSI values

creates_directories:
  - Analysis/outputs/

requires:
  skills: [hydro-et-estimation]
  packages: [xarray, scipy, climate_indices, numpy, pandas]
  credentials: []
  system: []

handoff_to: []
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: drought.index.spi / drought.index.spei (hydro-spi-computation, hydro-r-spei); PDSI via py-climate-indices. Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Skill Contract

### What this skill does
This skill calculates standard drought indices, including the Standardized Precipitation Index (SPI), Standardized Precipitation Evapotranspiration Index (SPEI), and Palmer Drought Severity Index (PDSI) for point or gridded data.

### What you need before running this skill
1. Monthly precipitation data
2. Monthly PET data (if computing SPEI or PDSI)
3. Installed Python packages: xarray, scipy, climate_indices, numpy, pandas

### What this skill produces
- Computed drought indices, located in Analysis/outputs/ (NetCDF or CSV)

### Directory structure created
```
Analysis/
  outputs/
```

### Passing output to the next skill
Users can analyze the NetCDF files created in Analysis/outputs/.

# Compute Drought Indices

A focused skill designed to compute meteorological and hydrological drought indices (SPI, SPEI, PDSI).

## When to use this skill

**Use this skill when:**
- Calculating the Standardized Precipitation Index (SPI) at various timescales (1, 3, 6, 12, 24 months).
- Calculating the Standardized Precipitation Evapotranspiration Index (SPEI).
- Calculating the Palmer Drought Severity Index (PDSI).

## SPI: Standardized Precipitation Index

Fits a Gamma distribution to precipitation data per calendar month and transforms it to a standard normal distribution.

```python
import numpy as np
import pandas as pd
import xarray as xr
from scipy.stats import gamma, norm

def compute_spi_1d(precip_series, scale=3):
    """
    Computes SPI for a 1D pandas Series of monthly precipitation.
    Handles zero precipitation using a mixed distribution.
    """
    # Calculate rolling sum for the given timescale
    roll_p = precip_series.rolling(window=scale).sum().dropna()
    
    spi_series = pd.Series(index=roll_p.index, dtype=float)
    
    # Fit per calendar month
    for month in range(1, 13):
        idx = roll_p.index.month == month
        data = roll_p[idx].values
        
        # Handle zero-precipitation months
        q = (data == 0).sum() / len(data)
        non_zero_data = data[data > 0]
        
        if len(non_zero_data) > 0:
            # Fit Gamma distribution via MLE
            shape, loc, scale_param = gamma.fit(non_zero_data, floc=0)
            
            # CDF
            cdf = gamma.cdf(data, shape, loc=loc, scale=scale_param)
            
            # Mixed CDF
            h = q + (1 - q) * cdf
            
            # Transform to standard normal
            spi = norm.ppf(h)
            spi_series.loc[idx] = spi
            
    return spi_series
```

Classifications:
- Extreme Dry: < -2.0
- Severe Dry: -2.0 to -1.5
- Moderate Dry: -1.5 to -1.0

## SPEI: Standardized Precipitation Evapotranspiration Index

Uses a climatic water balance (D = P - PET) and fits a log-logistic distribution.

```python
import scipy.stats as stats
import pandas as pd

def compute_spei_1d(precip, pet, scale=3):
    """
    Computes SPEI for 1D pandas Series given Precipitation and PET.
    """
    d = precip - pet
    roll_d = d.rolling(window=scale).sum().dropna()
    
    spei_series = pd.Series(index=roll_d.index, dtype=float)
    
    for month in range(1, 13):
        idx = roll_d.index.month == month
        data = roll_d[idx].values
        
        if len(data) > 0:
            # Fit log-logistic (Fisk) distribution
            c, loc, scale_param = stats.fisk.fit(data)
            cdf = stats.fisk.cdf(data, c, loc=loc, scale=scale_param)
            
            spei = stats.norm.ppf(cdf)
            spei_series.loc[idx] = spei
            
    return spei_series
```

## PDSI: Palmer Drought Severity Index

For PDSI, recommend utilizing the specialized `climate_indices` package.

```python
from climate_indices import indices

# Example usage (pseudocode):
# pdsi_values = indices.pdsi(precip_array, pet_array, awc_array, data_year_start, data_year_end)
```

## Agent Best Practices

1. **Storage:** Output calculated indices as NetCDF or CSV saved to `Analysis/outputs/`.
2. **Implementation:** Ensure both point (pandas Series) and gridded (xarray DataArray using `xr.apply_ufunc`) implementations are considered based on user needs.
3. **Timescales:** Clearly specify timescales (e.g., SPI-3 for agricultural drought, SPI-12 for hydrological drought).
