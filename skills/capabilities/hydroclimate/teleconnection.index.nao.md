---
name: teleconnection.index.nao
description: North Atlantic Oscillation index from sea-level pressure (Hydroclimatology and land–atmosphere).
---

# North Atlantic Oscillation index from sea-level pressure

`teleconnection.index.nao` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<monthly,grid>[sea_level_pressure]`
- Out `file`: `series<monthly,region>[climate_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `season` | string |  | e.g. DJFM for the winter index; omit for monthly |
| `base_start` | string | `"1951"` |  |
| `base_end` | string | `"2000"` |  |

## Methods

### Station-based NAO (Lisbon minus Stykkisholmur/Reykjavik) from SLP (`nao.station_difference`)
Take sea-level pressure at the grid cells nearest Lisbon (or Ponta Delgada) and Stykkisholmur/Reykjavik; standardize each by its own monthly or seasonal base-period mean and standard deviation; the index is the southern minus the northern standardized pressure.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Hurrell1995 (Hurrell, J. W. (1995). Decadal trends in the North Atlantic Oscillation: Regional temperatures and precipitation. Science, 269(5224), 676–679.)
- Implementations: `python:xarray.Dataset.sel`
- Validation sources: published: Hurrell station-based NAO index (NCAR Climate Data Guide)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### PC-based NAO: leading EOF of Atlantic-sector SLP anomalies (`nao.pc`)
Compute monthly or seasonal SLP anomalies over 20–80°N, 90°W–40°E; weight by sqrt(cos(latitude)); the index is the standardized leading principal component, signed so that positive means a stronger Azores–Iceland gradient.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Hurrell1995 (Hurrell, J. W. (1995). Decadal trends in the North Atlantic Oscillation: Regional temperatures and precipitation. Science, 269(5224), 676–679.)
- Implementations: `python:eofs.xarray.Eof`, `python:xeofs.single.EOF`
- Validation sources: published: Hurrell PC-based NAO index (NCAR Climate Data Guide)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `era5-monthly`, dataset `cmip6-pangeo-monthly`
- Shared transforms that can prepare its input: `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `teleconnection.phase` (Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index), `teleconnection.lagged_correlation` (Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields))
- Also accepted by 61 analyses that take any series.
