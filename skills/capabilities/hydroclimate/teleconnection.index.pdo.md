---
name: teleconnection.index.pdo
description: Pacific Decadal Oscillation index from North Pacific SST (Hydroclimatology and land–atmosphere).
---

# Pacific Decadal Oscillation index from North Pacific SST

`teleconnection.index.pdo` · Hydroclimatology and land–atmosphere · Climate-mode indices (ENSO, PDO, NAO, AMO), phases, composites and lagged correlation with hydrologic variables. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<monthly,grid>[sea_surface_temperature]`
- Out `file`: `series<monthly,region>[climate_index]:index`
- Out `pattern`: `grid<static,grid>[sea_surface_temperature]:eofs`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `base_start` | string | `"1901"` |  |
| `base_end` | string | `"2000"` |  |
| `remove_global_mean` | boolean | `true` |  |

## Methods

### PDO as the leading EOF of North Pacific SST anomalies (Mantua, Zhang) (`pdo.eof_mantua`)
Compute monthly SST anomalies poleward of 20°N in the North Pacific; subtract the monthly global-mean SST anomaly; weight by sqrt(cos(latitude)); the PDO pattern is the leading EOF (same solver as multivariate.eof) and the index is its principal component standardized over the base period.
- Assumes At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`
- References: Mantua1997 (Mantua, N. J., Hare, S. R., Zhang, Y., Wallace, J. M., & Francis, R. C. (1997). A Pacific interdecadal climate oscillation with impacts on salmon production. Bulletin of the American Meteorological Society, 78(6), 1069–1079.); Zhang1997pdo (Zhang, Y., Wallace, J. M., & Battisti, D. S. (1997). ENSO-like interdecadal variability: 1900–93. Journal of Climate, 10(5), 1004–1020.)
- Implementations: `python:eofs.xarray.Eof`, `python:xeofs.single.EOF`, `r:stats::prcomp`
- Validation sources: published: NOAA NCEI PDO index (ERSSTv5)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### PDO by projection onto a fixed reference pattern (NCEI convention) (`pdo.projection`)
Regress North Pacific SST anomalies (poleward of 20°N) on a reference PDO index over their overlap to obtain a regression map; project each month's anomaly field onto that map to obtain the index.
- References: Mantua1997 (Mantua, N. J., Hare, S. R., Zhang, Y., Wallace, J. M., & Francis, R. C. (1997). A Pacific interdecadal climate oscillation with impacts on salmon production. Bulletin of the American Meteorological Society, 78(6), 1069–1079.); Huang2017ersst (Huang, B., et al. (2017). Extended Reconstructed Sea Surface Temperature, version 5 (ERSSTv5). Journal of Climate, 30, 8179–8205.)
- Implementations: `python:eofs.xarray.Eof`
- Validation sources: published: NOAA NCEI PDO index (ersst.v5.pdo.dat)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- At least 30 values (e.g. a 30-year base period): checked by `qaqc.completeness`

## Where its data come from and go
- Fed by: dataset `noaa-ersst-v5`, dataset `era5-monthly`, dataset `noaa-ersst-v5-monthly`
- Shared transforms that can prepare its input: `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Feeds: `teleconnection.phase` (Climate-mode phases (El Niño, La Niña, neutral; positive and negative NAO or PDO) from an index), `teleconnection.lagged_correlation` (Lagged correlation between a climate index and a hydrologic variable or field (pass p-values to stats.field_significance for fields))
- Also accepted by 73 analyses that take any series.
