---
name: teleconnection.index.amo
description: Atlantic Multidecadal Oscillation index from North Atlantic SST (Hydroclimatology and land–atmosphere).
---

# Atlantic Multidecadal Oscillation index from North Atlantic SST

`teleconnection.index.amo` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<monthly,grid>[sea_surface_temperature]`
- Out `file`: `series<monthly,region>[climate_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `smoothing_years` | integer | `0` | Running-mean window in years (10 for the smoothed index) |
| `base_start` | string |  |  |
| `base_end` | string |  |  |

## Methods

### AMO as detrended North Atlantic mean SST (Enfield) (`amo.enfield`)
Average SST over the North Atlantic 0–70°N with area weights; take monthly anomalies; remove a linear trend fitted over the record; optionally smooth with a 10-year running mean.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Enfield2001 (Enfield, D. B., Mestas-Nuñez, A. M., & Trimble, P. J. (2001). The Atlantic Multidecadal Oscillation and its relation to rainfall and river flows in the continental U.S. Geophysical Research Letters, 28(10), 2077–2080.)
- Implementations: `python:scipy.signal.detrend`
- Validation sources: published: NOAA PSL AMO index (Enfield et al. definition)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### AMO relative to near-global mean SST (Trenberth and Shea) (`amo.trenberth_shea`)
Average SST anomalies over the North Atlantic (0–60°N, 80°W–0°) and subtract the 60°S–60°N mean SST anomaly each month, removing the globally forced signal instead of a linear trend.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: TrenberthShea2006 (Trenberth, K. E., & Shea, D. J. (2006). Atlantic hurricanes and natural variability in 2005. Geophysical Research Letters, 33(12), L12704.)
- Implementations: `python:xarray.DataArray.weighted`
- Validation sources: cross_implementation: Correlation with the Enfield index on the same SST product
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `noaa-ersst-v5`, dataset `era5-monthly`, dataset `noaa-ersst-v5-monthly`
- Shared transforms that can prepare its input: `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `teleconnection.phase` (Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index), `teleconnection.lagged_correlation` (Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields))
- Also accepted by 61 analyses that take any series.
