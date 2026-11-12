---
name: fetch.argo
description: Argo float profiles through argopy (GDAC or ERDDAP) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Argo float profiles through argopy (GDAC or ERDDAP)

`fetch.argo` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `float` | string |  | WMO number |
| `start` | string |  |  |
| `end` | string |  |  |
| `pres_max` | number | `2000` |  |
| `mode` | string (standard, expert) | `"standard"` |  |

## Methods

### argopy data fetcher (`fetch.argo.argopy`)
Fetch profiles for the region, float or period in 'standard' user mode (adjusted values with good QC flags only) and return temperature, practical salinity and pressure per profile.
- References: Wong2020 (Wong, A. P. S., Wijffels, S. E., Riser, S. C., Pouliquen, S., Hosoda, S., Roemmich, D., … Park, H.-M. (2020). Argo data 1999–2019: Two million temperature-salinity profiles and subsurface velocity observations from a global array of profiling floats. Frontiers in Marine Science, 7, 700.); MazeBalem2020 (Maze, G., & Balem, K. (2020). argopy: A Python library for Argo ocean data analysis. Journal of Open Source Software, 5(53), 2425.)
- Implementations: `python:argopy.DataFetcher`
- Runs: library script `python/fetch.argo.argopy.py`, tested: Gulf of Mexico bbox -90,24,-86,27, 2023-06, pres_max 500, standard mode (89 profiles, 22 floats, 20814 rows, 14 s), 2026-11-08; library script `python/fetch.argo.argopy.py`, tested: same script as the bbox variant (float path not run separately)

## Datasets

### Argo float temperature and salinity profiles (`argo-profiles`)
Argo (GDAC via argopy). global ice-free ocean, 0-2000 dbar (deeper for Deep Argo), 1999-present, about 10-day cycles per float. Cite Wong2020, MazeBalem2020.
- Delayed-mode profiles are preferred for trends.
