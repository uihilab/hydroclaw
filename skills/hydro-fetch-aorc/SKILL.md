---
name: hydro-fetch-aorc
description: Use when a study needs NOAA AORC v1.1 forcing (1 km, CONUS, 1979 on); covers the fetch skill, its daily output, units, and known record breaks.
---

# NOAA AORC forcing

## Tools
- Capability `fetch.forcing.gridded` with `product: "aorc"` (dataset `aorc`, method `fetch.forcing_subset`). Compute skill: `hydro-fetch-aorc`.
- Sequence: `find_tools "AORC forcing"` → `plan_study` with goal `fetch.forcing.gridded` (or a downstream goal; the planner adds the fetch) → `run_plan`. For one fetch only: `hydro run_hydro_skill` with `hydro-fetch-aorc` and params `dataDir`, `yearStart`, `yearEnd`, `bbox {lonMin, lonMax, latMin, latMax}`.
- Then `transform.domain_mean` (skill `hydro-dataset-aggregate`), `transform.point_extract`, or `transform.regrid` (see `hydro-spatial`).
- Public S3 Zarr store; no credentials. The skill is a singleton with a 4-hour timeout and 8 GB memory limit; it skips days already on disk.

## Choosing a product
| Option | When to use | Reference |
|---|---|---|
| AORC v1.1 (`hydro-fetch-aorc`) | CONUS forcing at ~1 km; NWM calibration baseline; long hourly-based record | Fall2023 |
| NLDAS-2 (`hydro-fetch-nldas`) | Coarser (0.125°) CONUS forcing; comparison with AORC | Xia2012 |
| ERA5 (`hydro-fetch-era5`) | Outside CONUS, or a global reanalysis is required | Hersbach2020 |
| Point series (`hydro-open-meteo-fetch`) | One site, daily, no grid needed | OpenMeteo, Hersbach2020 |

## Data and checks
- Output: one NetCDF per UTC day in `<dataDir>/processed/aorc_YYYYMMDD_south_states.nc`, plus `manifest.json` (days requested, successful, failed, `coveragePct`, gap list).
- The skill aggregates hourly values to daily: `precip` is the 00–23 UTC sum; all other variables are daily means.
- Native units, not converted: `precip` kg m-2 (= mm); `temp` K; `specific_humidity` kg kg-1; `shortwave` and `longwave` W m-2; `pressure` Pa; `u_wind` and `v_wind` m s-1 at 10 m. Canonical units are degC, MJ m-2 d-1 (W m-2 × 0.0864), and kPa; record conversions in `register_dataset` variables or the aggregation step.
- `yearStart` and `yearEnd` are limited to 1979–2024 by the manifest schema.
- Require `coveragePct` ≥ 80 before analysis; list missing days in the report. Run `qaqc.completeness` and `qaqc.range` on the domain-mean series.

## Reporting
- Dataset, version (v1.1), bounding box, period, variables, and the coverage from `manifest.json`.
- Daily aggregation rule (UTC day; sum for precipitation, mean otherwise).
- Methods text comes from the run record (`methodsText` of `hydro-fetch-aorc`); cite Fall2023.

## Pitfalls
- Always pass `bbox` from the confirmed scope. Without it the skill falls back to a fixed southern-U.S. box (−109 to −75°E, 24.5 to 38°N).
- UTC days do not match station observation days (often 7 a.m. local). Shift or aggregate to monthly before comparing with gauges.
- The daily output has mean temperature only, no Tmax or Tmin, and wind at 10 m. FAO-56 ET0 needs Tmax, Tmin, and 2 m wind (see `hydro-et-estimation`).
- AORC input sources change over the record (Fall2023). Earlier HydroClaw work flagged a shift in wind speed from 2018. Run `changepoint.single` (Pettitt) on long domain-mean series before any trend analysis and report the result.
- Full-CONUS multi-decade requests take hours and tens of GB. Fetch the study box only.
