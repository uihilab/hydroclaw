---
name: hydro-drought-indices
description: Drought indices (SPI, SPEI, PDSI, EDDI) and drought events (onset, duration, severity) from monthly climate data; use for drought characterization.
---

# Drought Indices and Events

## Tools
- Indices: `drought.index.spi` (validated `hydro-spi-computation`, gamma MLE; `hydro-r-spei` with `index: spi`, gamma ub-PWM), `drought.index.spei` (validated `hydro-r-spei`, log-logistic), `drought.index.pdsi` and `drought.index.eddi` (climate-indices via `run_method`; catalog `py-climate-indices`). Other packages: xclim (`py-xclim`), SPEI (`r-spei-spi`, `r-spei-spei`).
- Inputs: `fetch.climate.daily` (`hydro-open-meteo-fetch`) or a registered dataset → `transform.resample` (`hydro-resample`, `agg: sum`, `target_freq: monthly`). PET for SPEI and PDSI: `et.reference.temperature` or `et.reference` (see hydro-et-estimation). Gridded products: `transform.domain_mean` (`hydro-dataset-aggregate`).
- Events: `drought.events` on the index or on streamflow.
- Recipe `drought-characterization`: climate → monthly → SPI and SPEI → annual → `trend.monotonic` → figure. Sequence: `find_tools "drought"` → `plan_study` with `recipe_id: "drought-characterization"` or `goal {capability: "drought.index.spei"}` → `run_plan`.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| SPI, gamma by MLE (`spi.gamma_mle`) | Precipitation-only drought; WMO standard | McKee1993, Thom1958 |
| SPI, gamma by ub-PWM (`spi.gamma_pwm`) | Consistency with SPEI from the same package | McKee1993, Begueria2014 |
| SPI, Pearson III (`spi.pearson3`) | Arid climates where gamma fits poorly | Guttman1999, Stagge2015 |
| SPEI, log-logistic (`spei.loglogistic`) | Warming matters; climatic water balance P − ET0 | VicenteSerrano2010, Begueria2014 |
| SPEI, Pearson III (`spei.pearson3`) | Sensitivity to the distribution | VicenteSerrano2010, Stagge2015 |
| PDSI (`pdsi.palmer`) | Comparison with US drought monitoring; soil water balance | — (see `describe_capability`) |
| EDDI (`eddi.nonparametric`) | Flash drought; evaporative demand alone | Hobbins2016, McEvoy2016 |
| Threshold level with pooling (`drought.threshold_level_pooled`, lfstat) | Streamflow or index deficits; dependent events merged | Fleig2006 |
| PET: Hargreaves, Thornthwaite, FAO-56 Penman–Monteith | Temperature only (Hargreaves monthly or daily, Thornthwaite monthly); full weather data (FAO-56) | HargreavesSamani1985, Thornthwaite1948, Allen1998 |

Timescales: 1–3 months for meteorological and soil-moisture drought, 6 for seasonal, 12–24 for hydrological drought and reservoirs. Classes (McKee1993): 0 to −0.99 mild, −1.0 to −1.49 moderate, −1.5 to −1.99 severe, ≤ −2.0 extreme.

No tool yet: self-calibrating PDSI (`pdsi.self_calibrated`) and run-theory events on an index (`drought.run_theory`). Follow step 4 of CLAUDE.md.

## Data and checks
- Input: contiguous monthly precipitation in mm (`precip_mm`); SPEI and PDSI also need monthly ET0 in mm (`pet_mm`); PDSI needs available water capacity (`awc`).
- Base period: at least 30 years (`min_length_30`), stated as `calibration_start` and `calibration_end`. Daily data must pass the monthly coverage rule (`min_coverage`) before summing.
- Diagnostics added by the planner: `stationary` → `trend.monotonic`, `changepoint.single`; `complete` and `min_length_30` → `qaqc.completeness`.
- Claim checks: `record_years`, `record_gt_30yr`, `all_scales_computed`. `hydro-spi-computation` clips values to ±3.09, as climate-indices does.

## Reporting
- Index, timescales, distribution and fitting method, calibration period, PET method, and data source with period.
- Event table: onset, end, duration (months), severity (cumulative deficit), intensity and minimum value, with the threshold (e.g. −1.0).
- Figures: index time series with class thresholds (`figure.timeseries`); maps through `figure.map` for gridded indices.
- Trend in annual or seasonal index values from `trend.monotonic`. Methods text comes from the run record.

## Pitfalls
- The first k − 1 months of a k-month index are undefined; do not fill them.
- MLE and PWM fits give different values for the same data; do not mix them within a comparison.
- SPEI depends on the PET method. Temperature-only PET, Thornthwaite in particular, overstates drying under warming relative to FAO-56; name the method and test sensitivity when trends matter.
- Months with many zeros in arid climates give a truncated distribution; SPI near the lower bound there is not comparable with humid sites.
- The calibration period sets the zero; changing it shifts every value and the trend in event counts.
- The original PDSI has a fixed, built-in timescale (roughly 9–12 months) and is not spatially comparable; prefer SPEI for cross-region work.
