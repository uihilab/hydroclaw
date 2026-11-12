---
name: teleconnection.index.enso
description: ENSO index from sea-surface temperature (ONI, Niño 3.4, relative ONI) (Hydroclimatology and land–atmosphere).
---

# ENSO index from sea-surface temperature (ONI, Niño 3.4, relative ONI)

`teleconnection.index.enso` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<monthly,grid>[sea_surface_temperature]`
- Out `file`: `series<monthly,region>[climate_index]:index`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `base` | string (sliding_30y, fixed) | `"sliding_30y"` |  |
| `base_start` | string | `"1991"` |  |
| `base_end` | string | `"2020"` |  |
| `smoothing_months` | integer | `3` |  |

## Methods

### Oceanic Niño Index (NOAA CPC convention) (`enso.oni_cpc`)
Average ERSSTv5 SST over the Niño 3.4 region (5°N–5°S, 170°W–120°W) with cos(latitude) weights; take anomalies from centred 30-year base periods updated every 5 years; apply a 3-month running mean.
- References: Huang2017ersst (Huang, B., et al. (2017). Extended Reconstructed Sea Surface Temperature, version 5 (ERSSTv5). Journal of Climate, 30, 8179–8205.)
- Implementations: `python:xarray.DataArray.rolling`
- Validation sources: published: NOAA CPC Oceanic Niño Index table
- Runs: library script `python/enso.oni.py`, tested: 2026-11-09, through the runner: ERSSTv5 Nino-3.4 monthly means 1949-12 to 2026-10 against the NOAA CPC ONI table; 728 of 728 seasons 1966-2026 within 0.012 degC (latest base 1996-2025). 1950-1965 need base periods from 1936 and are flagged as incomplete

### Niño 3.4 anomaly with a fixed base period (Trenberth) (`enso.nino34_fixed`)
Average SST over the Niño 3.4 region; subtract the monthly climatology of a fixed base period; smooth with a 5-month running mean.
- References: Trenberth1997 (Trenberth, K. E. (1997). The definition of El Niño. Bulletin of the American Meteorological Society, 78(12), 2771–2777.)
- Implementations: `python:xarray.DataArray.rolling`
- Validation sources: published: NOAA CPC monthly Niño region SST indices (sstoi.indices)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Relative Oceanic Niño Index (`enso.roni`)
Subtract the tropical-mean (20°N–20°S) SST anomaly from the Niño 3.4 anomaly each month, rescale so its variance matches the Niño 3.4 anomaly over the base period, and apply a 3-month running mean.
- References: LHeureux2024 (L'Heureux, M. L., Tippett, M. K., Wheeler, M. C., Nguyen, H., Narsey, S., Johnson, N., et al. (2024). A relative sea surface temperature index for classifying ENSO events in a changing climate. Journal of Climate, 37(4), 1197–1211.)
- Implementations: `python:xarray.DataArray.weighted`
- Validation sources: published: NOAA CPC Relative ONI table
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `noaa-ersst-v5`, dataset `era5-monthly`, dataset `noaa-ersst-v5-monthly`
- Shared transforms that can prepare its input: `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `teleconnection.phase` (Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index), `teleconnection.lagged_correlation` (Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields))
- Also accepted by 61 analyses that take any series.
