---
name: fetch.climate.station
description: Station and climate-division records (GHCN-Daily, AgriMet, Meteostat, nClimDiv) (Hydroclimatology and land–atmosphere).
---

# Station and climate-division records (GHCN-Daily, AgriMet, Meteostat, nClimDiv)

`fetch.climate.station` · Hydroclimatology and land–atmosphere · Fetchers for station records, gridded climate, hourly forcing, climate-index tables, CMIP6 projections and flux towers. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `stations` | string[] |  | Station or division ids; omit to select by bbox |
| `bbox` | number[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `variables` | string[] |  |  |
| `product` | string (ghcnd, agrimet, meteostat, nclimdiv) |  |  |

## Methods

### Station and division records from agency archives (`fetch.station_archive`)
Query station daily summaries (NCEI Access Data Service for GHCN-Daily, USBR AgriMet daily service, Meteostat) or climate-division files (nClimDiv); keep quality flags; convert to canonical units; long format with a site column.
- References: Menne2012 (); Vose2014 (Vose, R. S., Applequist, S., Squires, M., Durre, I., Menne, M. J., Williams, C. N., Jr., et al. (2014). Improved historical temperature and precipitation time series for U.S. climate divisions. Journal of Applied Meteorology and Climatology, 53(5), 1232–1251.)
- Implementations: `python:meteostat.daily`, `python:pandas.read_csv`, `python:pandas.read_fwf`
- Runs: library script `python/fetch.station_archive.py`, tested: ghcnd: Boulder CO point 40.01,-105.27 PRCP 2023 (nearest station US1COBO0456, 349 rows, 26 s) and bbox -105.35,39.95,-105.2,40.05 PRCP/TMAX/TMIN Jun 2023 (2 stations, 60 rows); nclimdiv: Boulder -> division 0504 pcpn/tmpc/pdsi 2023 (12 rows); agrimet: Boise 43.6,-116.2 PP/MX/MN/ETRS Jun 2023 (BOII, 30 rows); run 2026-11-05; library script `python/fetch.station_archive.meteostat.py`, tested: Boulder CO 40.01,-105.27 prcp/tmax/tmin 2023 (nearest station with observed values of all three: KFNL0, 54 km, 352 rows, forecast-model values set missing, ~10 s); given stations KBDU0,KBJC0 Jun 2023 (51 rows); run 2026-11-05

## Datasets

### GHCN-Daily station observations (`ghcnd`)
NOAA NCEI. Global land stations (>100,000), 1763–present, daily. Cite Menne2012.
- Raw files store PRCP in tenths of mm and TMAX/TMIN in tenths of degC; the Access Data Service can return metric units. Check the units before analysis.
- Drop values with a quality flag (QFLAG) and count them. Zero and missing are different: missing days counted as zero bias totals and SPI low.
- Daily totals end at the local observation time (often 7 a.m.), not midnight UTC; align before comparing with gridded products.
- The NCEI Access Data Service needs no key; the CDO API v2 needs a token in NOAA_CDO_TOKEN (get_environment: noaa_cdo) and returns at most 1000 records per request.

### NOAA nClimDiv climate-division monthly temperature, precipitation and drought indices (`nclimdiv`)
NOAA NCEI. 344 CONUS climate divisions, states and nation, 1895–present, monthly. Cite Vose2014.
- Values are area averages for climate divisions, states or the nation, not station values; do not mix them with station records in one sample.

### USBR AgriMet agricultural weather stations (with ASCE reference ET) (`agrimet`)
U.S. Bureau of Reclamation. Pacific Northwest (Idaho, Oregon, Washington, Montana, Nevada), 1983–present, daily.

### Meteostat daily station data (`meteostat-daily`)
Meteostat. Global (GHCN, ISD and national services), varies by station, daily.
