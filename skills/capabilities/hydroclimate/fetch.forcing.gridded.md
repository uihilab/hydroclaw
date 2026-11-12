---
name: fetch.forcing.gridded
description: Hourly gridded meteorological forcing (AORC, NLDAS-2, ERA5) (Hydroclimatology and land–atmosphere).
---

# Hourly gridded meteorological forcing (AORC, NLDAS-2, ERA5)

`fetch.forcing.gridded` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<hourly,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `variables` | string[] |  |  |
| `product` | string (aorc, nldas2, era5) |  |  |

## Methods

### Hourly forcing from cloud stores and archives (`fetch.forcing_subset`)
Open AORC yearly Zarr stores on public S3, NLDAS-2 hourly files through NASA Earthdata, or ERA5 hourly through the CDS API; clip to the bounding box and period; write CF NetCDF with canonical units.
- References: Fall2023 (); Xia2012 (Xia, Y., Mitchell, K., Ek, M., Sheffield, J., Cosgrove, B., Wood, E., et al. (2012). Continental-scale water and energy flux analysis and validation for the North American Land Data Assimilation System project phase 2 (NLDAS-2): 1. Intercomparison and application of model products. Journal of Geophysical Research: Atmospheres, 117, D03109.); Hersbach2020 ()
- Implementations: `python:xarray.open_zarr`, `python:earthaccess.search_data`, `python:cdsapi.Client`, `r:ecmwfr::wf_request`
- Runs: through `hydro-fetch-aorc` (no separate library entry)

Skills that run this capability: `hydro-fetch-aorc`.

## Datasets

### ERA5 hourly single-level reanalysis (`era5-hourly`)
ECMWF Copernicus Climate Change Service. Global, 1940–present, 0.25°, hourly. Access needs credentials (cds). Cite Hersbach2020.
- Needs a Copernicus CDS key in ~/.cdsapirc and the dataset licence accepted on the CDS website (get_environment: copernicus_cds). HydroClaw never asks for or enters keys; if missing, tell the user and stop.
- Native units: tp m (accumulated), t2m and d2m K, sp and msl Pa, ssrd and strd J m-2 (accumulated), u10 and v10 m s-1 at 10 m. Relative humidity is not archived; derive it from t2m and d2m.
- Hourly accumulations are for the hour ending at the time stamp: a UTC daily total sums 01:00 to 00:00 of the next day; 00-23 UTC shifts precipitation by one hour.
- The most recent months are preliminary (ERA5T) and can change; record the retrieval date.
- Grid cells (~31 km) are not point values; station comparisons carry a scale mismatch. Longitudes may be 0-360; convert to -180-180 before clipping.
- Precipitation is a model forecast, not an observation; do not call it observed precipitation.
- Other single-level names: soil moisture `swvl1`, evaporation `e` (m, negative upward).

### NOAA Analysis of Record for Calibration (AORC) v1.1 hourly forcing (`aorc`)
NOAA NWS Office of Water Prediction. CONUS and contributing areas, 1979–present, ~1 km, hourly. Cite Fall2023.
- Public S3 Zarr store; no credentials. Always pass bbox from the confirmed scope: without it the fetch falls back to a fixed southern-U.S. box (-109 to -75 E, 24.5 to 38 N). Full-CONUS multi-decade requests take hours and tens of GB.
- Daily output aggregates hourly values over the UTC day: precipitation is the 00-23 UTC sum, other variables are daily means (no Tmax or Tmin; wind at 10 m, so FAO-56 ET0 needs other inputs).
- Native units: precip kg m-2 (= mm), temp K, specific_humidity kg kg-1, radiation W m-2, pressure Pa, wind m s-1 at 10 m. manifest.json gives coveragePct; require at least 80 % before analysis and list missing days.
- Input sources change over the record (Fall2023); a shift in wind speed from 2018 was seen. Test long domain-mean series with changepoint.single before trend analysis.
- UTC days do not match station observation days (often 7 a.m. local); shift or aggregate to monthly before comparing with gauges.
- For FAO-56 ET0, compute Tmax and Tmin from the hourly values, or use NLDAS-3 daily `Tair_min` and `Tair_max`.
- Precipitation is gauge-adjusted; gauges it ingests are not independent for evaluation.

### NLDAS-2 primary forcing (hourly) (`nldas2-forcing`)
NASA GES DISC. CONUS (25–53°N, 125–67°W), 1979–present, 0.125°, hourly. Access needs credentials (earthdata). Cite Xia2012.
- Needs a NASA Earthdata login in ~/.netrc (urs.earthdata.nasa.gov; get_environment: nasa_earthdata). HydroClaw never asks for or enters credentials.
- Variables Rainf, Tair (K), Qair (kg kg-1), PSurf (Pa), SWdown and LWdown (W m-2), Wind_E and Wind_N (m s-1 at 10 m). Read the precipitation units attribute: an hourly amount (kg m-2) sums to mm; a rate (kg m-2 s-1) needs x3600 per hour.
- Precipitation is gauge-based and temporally disaggregated: hourly timing is less reliable than daily totals. Files are in UTC.
- NLDAS-2 and NLDAS-3 differ in resolution, period and precipitation units; name the version in every table and figure.
- Gauges ingested in the precipitation are not independent for evaluation.
