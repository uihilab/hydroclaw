---
name: fetch.climate.gridded
description: Gridded daily or monthly climate fields (PRISM, Daymet, gridMET, CHIRPS, ERSSTv5, ERA5 monthly) (Hydroclimatology and land–atmosphere).
---

# Gridded daily or monthly climate fields (PRISM, Daymet, gridMET, CHIRPS, ERSSTv5, ERA5 monthly)

`fetch.climate.gridded` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<$t,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `variables` | string[] |  |  |
| `product` | string (prism, daymet, gridmet, chirps, ersstv5, era5-monthly) |  |  |

## Methods

### Spatial subset of gridded climate products (`fetch.gridded_subset`)
Open the product through its service (THREDDS/OPeNDAP, web service or CDS API), subset to the bounding box and period, and write CF NetCDF with canonical units.
- References: Daly2008 (); Thornton2021 (Thornton, P. E., Shrestha, R., Thornton, M., Kao, S.-C., Wei, Y., & Wilson, B. E. (2021). Gridded daily weather data for North America with comprehensive uncertainty quantification. Scientific Data, 8, 190.); Abatzoglou2013 (Abatzoglou, J. T. (2013). Development of gridded surface meteorological data for ecological applications and modelling. International Journal of Climatology, 33(1), 121–131.); Funk2015 (); Huang2017ersst (Huang, B., et al. (2017). Extended Reconstructed Sea Surface Temperature, version 5 (ERSSTv5). Journal of Climate, 30, 8179–8205.)
- Implementations: `python:pydaymet.get_bygeom`, `python:pygridmet.get_bygeom`, `r:prism::get_prism_dailys`, `python:xarray.open_dataset`, `python:cdsapi.Client`
- Runs: library script `python/fetch.gridded_subset.pygridmet.py`, tested: gridMET pr/tmmn/tmmx, bbox -105.5,39.75,-105,40.25 (Boulder), Jun 2023: 30 days x 12 x 12 cells, June total ~112 mm, Tmax mean 22.5 degC; run 2026-11-08; library script `python/fetch.gridded_subset.xarray.py`, tested: ersstv5 sst bbox -170,-5,-120,5 2023 (12 months x 5 x 26, mean 27.9 degC); chirps daily bbox 36.5,-1.5,37,-1 (Nairobi) Apr 2023 (30 days x 10 x 10, 159 mm) and chirps monthly 2023 (12 months, Apr 157 mm); run 2026-11-08; library script `r/fetch.gridded_subset.R`, tested: PRISM daily ppt/tmax bbox -105.5,39.75,-105,40.25 (Boulder) 2023-06-01..05 (5 days x 13 x 13 cells) and monthly ppt Jan-Jun 2023 (6 months); GeoTIFF output; run 2026-11-08

## Datasets

### PRISM daily gridded precipitation and temperature (`prism-daily`)
PRISM Climate Group, Oregon State University. CONUS, 1981–present, 4 km (800 m for some products). Cite Daly2008.
- File variable names: precipitation `ppt`, mean air temperature `tmean`.
- PRISM is gauge-based; gauges it ingests are not independent for evaluation.
- Daily totals often end at 12 UTC (local morning), not 00 UTC; align before daily scoring against reanalyses.

### Daymet v4 daily surface weather (`daymet`)
ORNL DAAC (NASA). North America, Hawaii, Puerto Rico, 1980–present, 1 km. Cite Thornton2021.
- File variable names: precipitation `prcp`, air temperature `tmax` and `tmin`, vapour pressure `vp`.

### gridMET daily surface meteorology with reference ET (`gridmet`)
Climatology Lab, University of California Merced. CONUS, 1979–present, 4 km. Cite Abatzoglou2013.

### CHIRPS v2.0 daily precipitation (`chirps`)
UCSB Climate Hazards Center. 50°S–50°N, all longitudes, 1981–present, 0.05°. Cite Funk2015.
- Land only, 50 S to 50 N, 1981 to present, 0.05 deg; ocean cells are missing (-9999), mask them before averaging. Units are mm per time step, summed when aggregating.
- Daily values are disaggregated from pentadal totals: daily intensity, wet-day frequency and extremes are weak; prefer pentadal or monthly analysis.
- CHIRPS blends station data: gauges used in the blend are not independent for evaluation.
- Performance degrades in complex terrain and where stations are sparse. Preliminary recent months are revised later; record the download date.
- File variable name: precipitation `precip`.

### NOAA Extended Reconstructed SST v5 (monthly) (`noaa-ersst-v5`)
NOAA NCEI (served by NOAA PSL). Global ocean, 1854–present, 2°. Cite Huang2017ersst.

### ERA5 monthly averaged single-level fields (`era5-monthly`)
ECMWF Copernicus Climate Change Service. Global, 1940–present, 0.25°. Access needs credentials (cds). Cite Hersbach2020.
- Needs a Copernicus CDS key in ~/.cdsapirc and the dataset licence accepted (get_environment: copernicus_cds).
- Monthly-means tp is a mean daily rate (m d-1): multiply by the days in the month for a monthly total.
- The most recent months are preliminary (ERA5T) and can change; record the retrieval date. Longitudes may be 0-360.
