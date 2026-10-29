---
name: hydro-fetch-noaa
description: Use when a study needs NOAA station or climate-division records (GHCN-Daily, nClimDiv) or other station archives; covers access, flags, units, and gaps.
---

# NOAA station and climate-division data

## Tools
- Capability `fetch.climate.station` (method `fetch.station_archive`) with `product`: `ghcnd`, `nclimdiv`, `agrimet`, or `meteostat`; params `stations` (omit to select by `bbox`), `bbox`, `start`, `end`, `variables`.
- Catalog methods for `run_method`: `py-meteostat` (GHCN, ISD and national services, no key), `js-hydrolang-data` (HydroLang `noaa` source, the NCEI CDO API v2).
- Sequence: `find_tools "GHCN daily station"` → `plan_study` with goal `fetch.climate.station` or a downstream goal → `run_plan`.
- Climate-mode index tables (ONI, PDO, AMO) are `fetch.climate.index_table`, not this skill.
- Credentials: GHCN-Daily through the NCEI Access Data Service (`ghcnd` dataset) needs no key. The CDO API v2 needs a token in `NOAA_CDO_TOKEN`; check with `hydro get_environment` (`noaa_cdo`). HydroClaw never asks for or enters tokens.

## Choosing a source
| Option | When to use | Reference |
|---|---|---|
| `ghcnd` | Daily P, Tmax, Tmin, snowfall, snow depth at stations; global | Menne2012 |
| `nclimdiv` | Monthly divisional, state, or national P, T, and drought indices from 1895 | Vose2014 |
| `agrimet` | Western U.S. agricultural stations with reference ET (ASCE method, Allen2005asce) | none verified for the dataset |
| `meteostat` | Quick global station access without a key | none verified |

## Data and checks
- GHCN-Daily raw files store PRCP in tenths of mm and TMAX/TMIN in tenths of degC; the Access Data Service can return metric units. Check the units in the output before analysis.
- Drop values with a quality flag (QFLAG) set; keep the count of dropped values.
- Station selection: require record completeness over the study period (`qaqc.completeness`), e.g. ≥ 90% of days per year and ≥ 30 years for climatology, SPI, or trends (`min_length_30`).
- Run `qaqc.range` for spikes and flat lines; `changepoint.single` for station moves or instrument changes before trend work.
- Fill only short gaps (`qaqc.gap_fill`, `max_gap` default 7 days) and report how many values were filled.

## Reporting
- Station ids, names, coordinates, elevation, period, completeness, and dropped or filled values.
- Selection criteria for stations.
- Methods text comes from the run record; cite Menne2012 (GHCN-Daily) or Vose2014 (nClimDiv).

## Pitfalls
- Daily totals end at the local observation time (often 7 a.m.), not midnight UTC. Align before comparing with gridded products.
- Zero and missing are different. Missing days counted as zero bias totals and SPI low.
- The CDO API v2 returns at most 1000 records per request; paging is required for long records.
- nClimDiv values are area averages, not station values; do not mix them with station records in one sample.

No tool yet: U.S. Drought Monitor maps and NOAA Atlas 14 point precipitation-frequency estimates (Atlas 14 appears only as a validation source for `precip.idf`). Follow step 4 of CLAUDE.md (`register_source` or `run_method`) and record the source; do not write a fetcher by hand.
