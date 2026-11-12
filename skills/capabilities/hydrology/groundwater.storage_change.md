---
name: groundwater.storage_change
description: Groundwater storage change from mapped head change and storage coefficient (Land hydrology).
---

# Groundwater storage change from mapped head change and storage coefficient

`groundwater.storage_change` · Land hydrology · Groundwater signatures, level statistics, drought index, hydrograph models, recharge, barometric efficiency, aquifer tests, stream depletion, trends at many wells, storage. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<annual,grid>[groundwater_level]`
- In `zones`: `geometry<static,region>[] (optional)`
- Out `file`: `series<annual,region>[groundwater_storage]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `specific_yield` | number |  |  |
| `storage_coefficient` | number |  | for confined aquifers, instead of specific yield |

## Methods

### Storage change as specific yield times head change times area (`dS.head_change`)
Difference consecutive annual head grids, multiply by specific yield (or the storage coefficient) and cell area, and sum within each zone.
- References: Konikow2011 (Konikow, L. F. (2011). Contribution of global groundwater depletion since 1900 to sea-level rise. Geophysical Research Letters, 38(17), L17401.)
- Implementations: `python:xarray.DataArray.diff`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `study-scope`, dataset `nhdplus-hr`, dataset `wbd-huc`, dataset `nldi-nhdplus-basins`, dataset `usgs-principal-aquifers`, dataset `glhymps-2`, `geo.streams.extract` (Stream network from a flow-accumulation threshold (raster and vector))
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 63 analyses that take any series.
