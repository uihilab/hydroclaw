---
name: hydro-fetch-nldas
description: Use when a study needs NLDAS forcing over North America (NLDAS-2 at 0.125° or NLDAS-3 at 0.01°); covers access, credentials, variables, and units.
---

# NLDAS forcing

## Tools
- NLDAS-2: capability `fetch.forcing.gridded` with `product: "nldas2"` (dataset `nldas2-forcing`, method `fetch.forcing_subset`, `earthaccess.search_data`). No validated compute skill yet; the planner runs the method's implementation and records it.
- NLDAS-3: `run_method` (runtime `node`) with catalog method `js-hydrolang-data`, HydroLang source `nldas` (`nldas-3-hourly`, `nldas-3-daily`, or `nldas-3-monthly`; public S3, 1979–2020 in the HydroLang configuration). No graph dataset or verified reference yet.
- Sequence: `find_tools "NLDAS forcing"` → `plan_study` with goal `fetch.forcing.gridded` (params `bbox`, `start`, `end`, `variables`, `product`) → `run_plan`. Then `transform.domain_mean`, `transform.point_extract`, or `transform.regrid` (see `hydro-spatial`).
- Credentials: NLDAS-2 needs a NASA Earthdata login in `~/.netrc` (`urs.earthdata.nasa.gov`). Check with `hydro get_environment` (`nasa_earthdata`). HydroClaw never asks for or enters credentials; if missing, tell the user and stop.

## Choosing a product
| Option | When to use | Reference |
|---|---|---|
| NLDAS-2 (0.125°, hourly, CONUS 25–53°N) | Established forcing with a long literature; land-surface model studies | Xia2012 |
| NLDAS-3 (0.01°, hourly/daily/monthly) | Fine-resolution comparison with AORC; daily Tmin/Tmax available | none verified |
| AORC v1.1 (~1 km) | CONUS calibration forcing | Fall2023 |

## Data and checks
- Variables: `Rainf`, `Tair` (K), `Qair` (kg kg-1), `PSurf` (Pa), `SWdown` and `LWdown` (W m-2), `Wind_E` and `Wind_N` (m s-1 at 10 m). NLDAS-3 daily adds `Tair_min` and `Tair_max`.
- Precipitation units differ by product: read the `units` attribute. An hourly amount (kg m-2) sums directly to mm; a rate (kg m-2 s-1) needs ×3600 per hour or ×86400 for a daily mean rate.
- Convert to canonical units: degC, kPa, MJ m-2 d-1 (W m-2 × 0.0864), mm.
- Files are in UTC. Require ≥ 80% of requested days before analysis and list gaps.
- Run `qaqc.completeness` and `qaqc.range` on domain-mean series.

## Reporting
- Product and version, resolution, bounding box, period, variables, unit conversions, and coverage.
- For AORC versus NLDAS comparisons, regridding method and target grid (conservative for precipitation).
- Methods text comes from the run record; cite Xia2012 for NLDAS-2. Do not cite a paper for NLDAS-3 until one is verified and added to `compute/references.bib`.

## Pitfalls
- NLDAS-2 and NLDAS-3 differ in resolution, period, and precipitation units. Name the version in every table and figure.
- NLDAS-2 precipitation is gauge-based and temporally disaggregated; hourly timing is less reliable than daily totals.
- Wind is at 10 m; convert to 2 m before FAO-56 ET0 (see `hydro-et-estimation`).
- The HydroLang NLDAS-3 configuration ends in 2020; check the period before planning.
- Daily NLDAS-3 files are UTC days; align with station observation days before evaluation.
