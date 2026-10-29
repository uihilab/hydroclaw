---
name: hydro-fetch-chirps
description: Use when a study needs CHIRPS v2.0 precipitation (0.05°, 50°S–50°N, 1981 on); covers access, units, and what the product resolves well.
---

# CHIRPS v2.0 precipitation

## Tools
- Capability `fetch.climate.gridded` with `product: "chirps"` (dataset `chirps`, method `fetch.gridded_subset`). No validated compute skill yet; the planner runs the method's package implementation and records it.
- Alternative: `run_method` with catalog method `js-hydrolang-data` (Node, HydroLang `chirps` source; daily, pentadal and monthly products at `p05` or `p25`).
- Sequence: `find_tools "CHIRPS precipitation"` → `plan_study` with goal `fetch.climate.gridded` or a downstream goal (e.g. `drought.index.spi`, `eval.product.continuous`) → `run_plan`.
- Then `transform.domain_mean` or `transform.point_extract` (see `hydro-spatial`). Public HTTPS; no credentials.

## Choosing a product
| Option | When to use | Reference |
|---|---|---|
| CHIRPS daily, 0.05° | Tropics and subtropics, drought and seasonal totals, long record | Funk2015 |
| CHIRPS monthly or pentadal | SPI/SPEI, trend and anomaly work; more reliable than daily values | Funk2015 |
| PRISM, Daymet, gridMET | CONUS studies that need station-dense daily fields | Daly2008, Thornton2021, Abatzoglou2013 |
| ERA5 | Outside 50°S–50°N, or other variables at the same time | Hersbach2020 |

## Data and checks
- Coverage: land only, 50°S–50°N, 1981 to present, 0.05°. Ocean cells are missing (fill value −9999); mask them before averaging.
- Units: mm per time step (day, pentad, or month). Canonical `precipitation` is mm, summed when aggregating (`transform.resample` with `agg: "sum"`).
- Records from 1981 give enough length for SPI on a 30-year base (`min_length_30`).
- Run `qaqc.completeness` and `qaqc.range` (negative or implausible values) on extracted series.
- To evaluate CHIRPS against gauges, use `eval.product.continuous` (methods `eval.error_stats`, `eval.kge`) and `eval.product.categorical` (`eval.contingency`); see `hydro-precip-evaluation`.

## Reporting
- Product (daily, pentadal, or monthly), version 2.0, resolution, domain, period, and whether the final or preliminary release was used.
- Domain-mean method and weights.
- Methods text comes from the run record; cite Funk2015.

## Pitfalls
- CHIRPS blends station data. Gauges used in the blend are not independent for evaluation; say so, or use stations outside the blend.
- Daily values are disaggregated from pentadal totals. Daily intensity, wet-day frequency, and extremes are weak; prefer pentadal or monthly analysis.
- Performance degrades in complex terrain and where stations are sparse; report this as a limitation.
- Preliminary data for recent months are revised later; fix the download date in the run record.
- Do not compare CHIRPS daily totals with station days without aligning the day definition.
