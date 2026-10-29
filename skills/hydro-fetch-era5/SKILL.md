---
name: hydro-fetch-era5
description: Use when a study needs ERA5 reanalysis (global, 0.25°, 1940 on), hourly or monthly; covers CDS access, accumulation conventions, and units.
---

# ERA5 reanalysis

## Tools
- Hourly: capability `fetch.forcing.gridded` with `product: "era5"` (dataset `era5-hourly`, method `fetch.forcing_subset`, `cdsapi.Client` or `ecmwfr::wf_request`).
- Monthly: capability `fetch.climate.gridded` with `product: "era5-monthly"` (dataset `era5-monthly`, method `fetch.gridded_subset`).
- Daily series at a point with no key: capability `fetch.climate.daily`, compute skill `hydro-open-meteo-fetch` (Open-Meteo archive, ERA5-based).
- Sequence: `find_tools "ERA5"` → `plan_study` with goal `fetch.forcing.gridded` or `fetch.climate.gridded` (params `bbox`, `start`, `end`, `variables`) → `run_plan`.
- Credentials: the CDS API needs a key in `~/.cdsapirc` and the dataset licence accepted on the CDS website. Check with `hydro get_environment` (`copernicus_cds`). HydroClaw never asks for or enters keys; if it is missing, tell the user to set it up and stop.

## Choosing a product
| Option | When to use | Reference |
|---|---|---|
| `era5-hourly` | Sub-daily forcing, daily Tmax/Tmin, wind, radiation for ET0 | Hersbach2020 |
| `era5-monthly` | Monthly climatology, anomalies, teleconnection work | Hersbach2020 |
| `hydro-open-meteo-fetch` | One or a few points, daily, no CDS account | OpenMeteo, Hersbach2020 |
| AORC or NLDAS-2 | CONUS studies at finer resolution | Fall2023, Xia2012 |

## Data and checks
- Native units: `tp` m (accumulated); `t2m` and `d2m` K; `sp` and `msl` Pa; `ssrd` and `strd` J m-2 (accumulated); `u10`, `v10` m s-1 at 10 m.
- Conversions to canonical units: precipitation ×1000 to mm; temperature −273.15 to degC; pressure ÷1000 to kPa; radiation J m-2 per day ÷ 10^6 to MJ m-2 d-1.
- Hourly accumulations are for the hour ending at the time stamp. A UTC daily total sums 01:00 to 00:00 of the next day.
- Monthly-means `tp` is a mean daily rate (m d-1); multiply by days in the month for a monthly total.
- Relative humidity is not archived; derive it from `t2m` and `d2m`.
- Keep requests small: scope `bbox`, only the variables needed, and the study period. Run `qaqc.completeness` on extracted series.

## Reporting
- Dataset (single levels, hourly or monthly means), variables, bounding box, period, grid (0.25°), and retrieval date.
- Unit conversions and the daily accumulation rule.
- Methods text comes from the run record; cite Hersbach2020 (and OpenMeteo when the point service was used).

## Pitfalls
- The most recent months are preliminary (ERA5T) and can change; record the retrieval date.
- Daily totals built from 00–23 UTC shift precipitation by one hour; use the 01–24 rule.
- ERA5 grid cells (~31 km) are not point values. Station comparisons carry a scale mismatch; report it.
- Longitudes may be 0–360; convert to −180–180 before clipping or extracting points.
- ERA5 precipitation is a model forecast, not an observation. Do not call it observed precipitation.
