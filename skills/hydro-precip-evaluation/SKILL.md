---
name: hydro-precip-evaluation
description: Evaluate and intercompare precipitation products against a reference (bias, RMSE, KGE, POD/FAR/CSI, maps); use for gridded or station product comparisons.
---

# Precipitation Product Evaluation and Intercomparison

## Tools
- Scope: `set_scope` with datasets and roles (`reference`, `evaluated`), domains and strata (season, month). Register local NetCDF, Zarr or CSV with `hydro register_dataset`; it is read in place, never copied. Fetchers: `fetch.forcing.gridded` (`hydro-fetch-aorc`), `fetch.climate.daily` (`hydro-open-meteo-fetch`), and the hydro-fetch-* skills.
- Matching: `transform.regrid` (xesmf, catalog `py-xarray-regrid`), `transform.point_extract` (grid to gauges), `transform.domain_mean` (`hydro-dataset-aggregate`, area-weighted, dask), `geo.zonal_stats` (`py-rasterstats`), `transform.resample` (`hydro-resample`), `transform.align`.
- Scores: `eval.product.continuous`, `eval.product.categorical`, `stats.model_skill` (`py-hydroeval`, `r-hydrogof`), `stats.probabilistic_skill` for ensembles, `climate.extremes.precipitation` for extremes. Maps: `dependence.correlation_field` with `stats.field_significance`. Figures: `figure.comparison`, `figure.map`.
- Sequence: `find_tools "precipitation evaluation"` → `plan_study` with `goal {capability: "eval.product.continuous", variables: ["precipitation"]}` and `forEach` over evaluated datasets × domains → add `eval.product.categorical` → `run_plan`. Bias adjustment: hydro-bias-correction. Return levels and IDF: hydro-frequency-analysis.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| Bias, relative bias, MAE, RMSE, r (`eval.error_stats`) | Every evaluation; per site, cell, season | JolliffeStephenson2012, Ebert2007 |
| KGE and components (`eval.kge`, `skill.kge_prime`) | Separate correlation, bias and variability errors | Gupta2009, Kling2012 |
| Contingency scores (`eval.contingency`) | Rain/no-rain detection: POD, FAR, CSI, frequency bias, HSS | JolliffeStephenson2012, Ebert2007 |
| CRPS, Brier, rank histogram (`crps.ensemble`, `brier.decomposition`, `rank_histogram.talagrand`) | Ensemble products or forecasts | Hersbach2000, GneitingRaftery2007, Brier1950, Hamill2001 |
| ETCCDI indices (`etccdi.precipitation`) | Compare extremes and wet-day intensity across products | Zhang2011, Bourgault2023 |
| FDR field significance (`fdr.wilks2016`) | Maps of local bias or correlation tests | Wilks2016, BenjaminiHochberg1995 |
| Conservative regridding (`regrid.xesmf`, `method: conservative`) | Products on different grids | — |

No tool yet: Taylor diagram (its statistics, standard deviation ratio, centred RMS difference and correlation, come from `eval.error_stats` outputs) and volumetric indices (`eval.volumetric`, AghaKouchak2013). Follow step 4 of CLAUDE.md.

## Data and checks
- Units: canonical mm per step. Convert at registration (`register_dataset` `variables: {precipitation: {var, units, toUnits, scale}}`): ERA5 `tp` is metres accumulated per hour, many models give kg m-2 s-1.
- Time: one accumulation window for all products. Gauge and PRISM days often end at 12 UTC or local morning, reanalyses at 00 UTC; align before daily scoring.
- Space: regrid all products to the coarsest grid conservatively, or extract every product at the gauges. Score on a common valid mask and a common period.
- Thresholds: 1 mm d-1 wet day by default (`threshold`); state it and test 0.1 and 10 mm d-1 if detection matters.
- Large data: aggregate with `hydro-dataset-aggregate` or `transform.domain_mean` before scoring; it chunks with dask and never loads the full array.
- `complete` is checked by `qaqc.completeness`; claim check `no_empty_variables` (`hydro-dataset-aggregate`).

## Reporting
- Table per product × domain × season: n pairs, mean bias (mm d-1), relative bias (%), MAE, RMSE, r, KGE with r, β and γ, and POD, FAR, CSI, frequency bias and HSS at the stated threshold.
- Maps of bias and correlation with FDR-significant cells marked; 1:1 scatter per product.
- Name the reference, resolutions, period, day boundary and regridding method. Methods text comes from the run record.

## Pitfalls
- Gauge-adjusted products (CHIRPS, PRISM, AORC, NLDAS) are not independent of the gauges they ingest; say so, or hold out stations.
- A point gauge is not a grid-cell average; representativeness error inflates RMSE for coarse products, especially for convective rain.
- Day-boundary mismatch turns timing offsets into misses and false alarms; check scores at 2–3-day or monthly totals.
- Bilinear regridding does not conserve precipitation; use conservative remapping for totals.
- Pooled scores are dominated by wet regions and a few large events; report by domain and season.
- CSI depends on the event base rate; report frequency bias and HSS alongside it.
