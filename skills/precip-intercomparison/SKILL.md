---
name: precip-intercomparison
description: Processes and statistically compares massive spatial precipitation datasets using distributed compute.
version: 1.0

inputs:
  - id: reference_dataset
    label: Reference Dataset
    type: file
    required: true
    formats: [NetCDF, Zarr]
    description: The baseline spatial precipitation dataset.
  - id: product_dataset
    label: Product Dataset
    type: file
    required: true
    formats: [NetCDF, Zarr]
    description: The precipitation dataset to evaluate against the reference.

outputs:
  - id: error_metrics
    label: Error Metrics
    path: output/
    format: NetCDF
    description: Computed statistical error metrics like RMSE and Bias maps.
  - id: taylor_diagram
    label: Taylor Diagram
    path: output/
    format: PNG
    description: Taylor Diagram visualization of the comparison.

creates_directories:
  - output/

requires:
  skills: []
  packages: [xarray, dask, netCDF4, zarr, scipy, skillmetrics, numpy, matplotlib]
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
This skill leverages distributed computing to process and statistically evaluate multi-terabyte spatial precipitation datasets, computing robust hydrological performance metrics and producing Taylor Diagrams.

### What you need before running this skill
1. A reference precipitation dataset (NetCDF or Zarr).
2. One or more product precipitation datasets to compare (NetCDF or Zarr).

### What this skill produces
- RMSE and Bias maps in output/ (NetCDF format)
- Taylor Diagrams in output/ (PNG format)

### Directory structure created
```
output/
```

### Passing output to the next skill
The statistical NetCDF outputs and diagram PNGs in the output/ directory can be directly used by paper-writing or reporting skills.

# Precipitation Field Intercomparison

A scalable, heavy-compute skill designed to orchestrate the processing and statistical comparison of massive gridded precipitation datasets.

## When to use this skill

**Use this skill when:**
- Working with multi-terabyte gridded climate data (NetCDF, Zarr).
- Conducting intercomparisons between different precipitation products (e.g., IMERG, CHIRPS, CMORPH, ground radar).
- Evaluating spatial datasets using robust metrics (RMSE, Bias, Correlation, Taylor Diagrams).
- Processing data that exceeds single-machine RAM limits.

**Key features:**
- **Distributed Compute:** Leverages `xarray` and `dask` for out-of-core, parallelized chunk processing.
- **Robust Metrics:** Implements standard Hydrological performance metrics.
- **Agentic Generation:** Instructs the LLM on how to scaffold the Python execution scripts properly.

## Quick Start: Distributed Processing

When asked to process large spatial datasets, agents should scaffold scripts that leverage Dask chunks immediately.

```python
import xarray as xr
import dask.array as da
import numpy as np

# Open multiple massive NetCDF files as a single dataset using Dask
reference_ds = xr.open_mfdataset("data/reference_*.nc", chunks={"time": 30, "lat": 100, "lon": 100})
product_ds = xr.open_mfdataset("data/product_*.nc", chunks={"time": 30, "lat": 100, "lon": 100})

# Ensure spatial and temporal domains align (Regridding if necessary)
# For this example, we assume they are already on the same grid.

# Compute Error Metrics Lazily
error = product_ds['precip'] - reference_ds['precip']
rmse = np.sqrt((error**2).mean(dim='time'))
bias = error.mean(dim='time')

# Trigger the heavy compute (this parallelizes across available cores)
rmse_computed = rmse.compute()
bias_computed = bias.compute()

# Save output
rmse_computed.to_netcdf("output/rmse_map.nc")
```

## Advanced Statistical Intercomparison

When agents are asked to perform rigorous product intercomparison, they should generate code that outputs Taylor Diagrams or multi-dimensional metrics.

```python
import xarray as xr
import numpy as np
import matplotlib.pyplot as plt
import skill_metrics as sm

def calculate_taylor_stats(reference, product):
    """
    Computes standard deviation, centered RMS difference, and correlation
    for use in a Taylor Diagram.
    """
    # Flatten spatial/temporal dimensions for bulk statistical comparison
    ref_flat = reference.values.flatten()
    prod_flat = product.values.flatten()
    
    # Remove NaNs
    valid = ~np.isnan(ref_flat) & ~np.isnan(prod_flat)
    ref_valid = ref_flat[valid]
    prod_valid = prod_flat[valid]
    
    # Calculate Taylor metrics
    taylor_stats = sm.taylor_statistics(prod_valid, ref_valid)
    return taylor_stats

# Example Agent Execution
ref_da = xr.open_dataset("reference.nc")['precip']
prod1_da = xr.open_dataset("product1.nc")['precip']
prod2_da = xr.open_dataset("product2.nc")['precip']

stats1 = calculate_taylor_stats(ref_da, prod1_da)
stats2 = calculate_taylor_stats(ref_da, prod2_da)

# Plotting the Taylor Diagram
fig = plt.figure(figsize=(8,8))
sm.taylor_diagram(
    np.array([stats1['sdev'][0], stats1['sdev'][1], stats2['sdev'][1]]),
    np.array([stats1['crmsd'][0], stats1['crmsd'][1], stats2['crmsd'][1]]),
    np.array([stats1['ccoef'][0], stats1['ccoef'][1], stats2['ccoef'][1]]),
    markerLabel=['Reference', 'Product 1', 'Product 2']
)
plt.savefig("output/taylor_diagram.png")
```

## Agent Best Practices

1. **Never load data into memory prematurely:** Always enforce the use of `chunks={}` in `open_dataset` or `open_mfdataset`. 
2. **Handle NaNs:** Climate data is notoriously incomplete. Instruct scripts to explicitly handle `np.nan` before executing statistical functions.
3. **Hardware Utilization:** Remind the runtime to export `OMP_NUM_THREADS` or initialize a `dask.distributed.Client` to maximize local cluster hardware.
