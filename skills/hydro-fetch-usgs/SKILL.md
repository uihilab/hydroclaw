---
name: hydro-fetch-usgs
description: Use when a study needs USGS gage data (daily discharge or stage, annual peaks, site metadata, groundwater levels); covers tools, units, codes, and QA.
---

# USGS water data

## Tools
- Compute skill `hydro-fetch-usgs` (validated against the NWIS peak file) for capabilities `fetch.streamflow.daily`, `fetch.streamflow.peaks`, and `fetch.site.metadata`. Params: `site` (e.g. `01646500`), `product` (`daily` | `peaks` | `both`), `start`, `end`, `parameter_code` (default `00060`; `00065` for stage), `check_only` (metadata only).
- Source: USGS Water Data OGC API (datasets `usgs-nwis-daily-discharge`, `usgs-nwis-daily-stage`, `usgs-nwis-peaks`, `usgs-nwis-site`). No credentials.
- Other capabilities: `fetch.streamflow.measurements` (field measurements), `fetch.groundwater.levels` (method `fetch.nwis_groundwater`), `fetch.waterquality.samples`. Catalog methods for `run_method`: `py-dataretrieval`, `r-dataretrieval`.
- Basin polygon and drainage area for a gage: `geo.basin.delineate` (see `hydro-spatial`).
- Sequence: `find_tools "USGS streamflow"` → `plan_study` with a downstream goal (e.g. `frequency.flood.annual`, `baseflow.separation`, `trend.monotonic`); the planner adds the fetch and QA steps → `run_plan`.

## Choosing a product
| Option | When to use | Reference |
|---|---|---|
| Daily values (`product: daily`) | Hydrographs, baseflow, low flows, trends, water balance | USGS_NWIS, HirschDeCicco2015 |
| Annual peaks (`product: peaks`) | Flood frequency (instantaneous water-year maxima) | USGS_NWIS |
| Field measurements | Rating-curve checks, stage–discharge work | USGS_NWIS |
| CAMELS-US (`fetch.camels_discharge`) | Large-sample studies on the 671 CAMELS basins | Newman2015, Addor2017 |

## Data and checks
- Daily output `usgs_{site}_daily.csv`: `date`, `flow_cfs`, `qualifier`, `approval_status`. Peaks output `usgs_{site}_peaks.csv`: `date`, `water_year`, `flow_cfs`, `qualifier`.
- Units are ft³ s-1. Canonical discharge is m³ s-1 (×0.0283168). State the unit in every table and figure.
- Run `qaqc.streamflow` (skill `hydro-qaqc-streamflow`: negatives, gaps, outliers, short-gap interpolation) before analysis.
- Separate approved (A) from provisional (P) values; analyses for publication use approved data or say otherwise.
- Peak qualification codes mark estimates, regulation, dam failure, and historic peaks. Review them before frequency analysis.
- Minimum record: ≥ 20 annual peaks for flood frequency (`min_length_20`), ≥ 30 years for trends or climatology.

## Reporting
- Site number, name, drainage area (from `fetch.site.metadata`), period, parameter code, missing days, and provisional fraction.
- Methods text comes from the run record (`methodsText` of `hydro-fetch-usgs`); cite USGS_NWIS.

## Pitfalls
- Daily means understate instantaneous peaks; use `peaks` for flood frequency, not annual maxima of daily means, unless the study says so.
- Water years run October–September (`year_start_month: 10` in `transform.resample`).
- Regulation, diversions, and urbanization violate stationarity; check site remarks and run `trend.monotonic` and `changepoint.single`.
- Ice-affected days carry estimated values (qualifier `e` or `Ice`); flag them in winter analyses.
- Instantaneous (15-minute) values have no fetch capability yet; use `run_method` with `py-dataretrieval` and record the call.
