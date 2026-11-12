---
name: teleconnection.phase
description: Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index (Hydroclimatology and land–atmosphere).
---

# Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index

`teleconnection.phase` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<monthly,region>[climate_index]:index`
- Out `file`: `events<event,region>[climate_index]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `threshold` | number | `0.5` |  |
| `min_months` | integer | `5` |  |

## Methods

### ENSO episodes by the CPC ONI rule (`phase.cpc_oni`)
A warm (cold) episode is a run of at least 5 consecutive overlapping 3-month seasons with ONI at or above +0.5 °C (at or below −0.5 °C); remaining seasons are neutral.
- References: Huang2017ersst (Huang, B., et al. (2017). Extended Reconstructed Sea Surface Temperature, version 5 (ERSSTv5). Journal of Climate, 30, 8179–8205.)
- Implementations: `python:pandas.Series.rolling`
- Validation sources: published: NOAA CPC ONI table (warm and cold episodes)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### ENSO events by the Trenberth Niño 3.4 rule (`phase.trenberth`)
An El Niño (La Niña) event occurs when the 5-month running mean of Niño 3.4 anomalies exceeds +0.4 °C (falls below −0.4 °C) for six months or more.
- References: Trenberth1997 (Trenberth, K. E. (1997). The definition of El Niño. Bulletin of the American Meteorological Society, 78(12), 2771–2777.)
- Implementations: `python:pandas.Series.rolling`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `cpc-teleconnection-indices`, dataset `ncei-pdo`, dataset `psl-amo`, `teleconnection.index.enso` (ENSO index from sea-surface temperature (ONI, Niño 3.4, relative ONI)), `teleconnection.index.pdo` (Pacific Decadal Oscillation index from North Pacific SST), `teleconnection.index.nao` (North Atlantic Oscillation index from sea-level pressure), `teleconnection.index.amo` (Atlantic Multidecadal Oscillation index from North Atlantic SST)
- Feeds: `teleconnection.composite` (Composites of a hydrologic variable or field by climate-mode phase, with significance)
- Also accepted by 18 analyses that take any series.
