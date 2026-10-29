---
name: hydro-water-quality
description: Use for river water quality: concentration-discharge and hysteresis, loads and yields (WRTDS, LOADEST), flow-normalized trends, nondetects, sediment and surrogate regressions, stream metabolism, stream temperature and criteria exceedance.
---

# Water Quality

## Tools
- Data: `fetch.waterquality.samples` (`wqp-samples-site`, `wqp-samples-region`, `usgs-samples`; params `characteristic`, `parameter_code`), `fetch.waterquality.continuous` (`usgs-continuous-wq`, `usgs-daily-wq`, `usgs-daily-sediment`), `fetch.attains` (`epa-attains`, needs an api.data.gov key), `fetch.sparrow` (`usgs-sparrow`). Daily discharge: `fetch.streamflow.daily` (`usgs-nwis-daily-discharge`); drainage area: `fetch.site.metadata` (`usgs-nwis-site`); air temperature: `fetch.climate.daily` (`open-meteo-archive`) or `fetch.climate.gridded` (`prism-daily`).
- Concentration and discharge: `waterquality.cq.relationship` (`by_season`, `min_samples`), `waterquality.cq.hysteresis` (subdaily concentration and discharge, optional event table).
- Loads: `waterquality.loads` (`window_y`, `window_q`, `window_s`, `year_start_month`, `model_number`) → `waterquality.loads.diagnostics` → `waterquality.yield` (`drainage_area_km2`).
- Trends: `waterquality.flow_normalized` (`window_side`) → `waterquality.flow_normalized.uncertainty` (`n_boot`, `block_length`); `waterquality.trend` (`year1`, `year2` or `group1`, `group2`). Without WRTDS: `waterquality.flow_adjust` → `trend.monotonic`. Nondetects: `waterquality.censored.summary` (`censor_col`).
- Sediment and sensors: `sediment.rating_curve`, `waterquality.surrogate_regression` (`max_time_offset_min`).
- Oxygen and temperature: `waterquality.do_saturation` (`salinity`, `elevation_m`), `metabolism.stream` (`latitude`, `longitude`, `mean_depth_m`, `model`), `temperature.air_water` (`aggregate`, `exclude_below_c`). Standards: `waterquality.criteria_exceedance` (`criterion`, `direction`, `averaging_period`, `allowed_exceedance_fraction`, `allowed_frequency_years`).
- Figures: `figure.waterquality`, `figure.timeseries`.
- Sequence: `find_tools "WRTDS"` (or "nitrate load", "stream metabolism") → `plan_study` with `goal {capability: "waterquality.trend"}` and `forEach` over sites or constituents → `run_plan`. No validated compute skill covers this domain yet; methods run through `hydro run_method` with the `method_id`, most of them in R (EGRET, NADA2, streamMetabolizer).

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| C-Q slope (`wq.cq.loglog_ols`), with CVc/CVq (`wq.cq.cv_ratio`) | Chemostatic, dilution or enrichment behaviour | Godsey2009, Thompson2011, Musolff2015 |
| Segmented C-Q (`wq.cq.segmented`) | Slope changes between low and high flows | Moatar2017, Muggeo2003 |
| WRTDS (`wq.load.wrtds`) | Default for loads and trends; about 100+ samples over decades | Hirsch2010, HirschDeCicco2015 |
| WRTDS-Kalman (`wq.load.wrtds_kalman`) | Best daily and annual loads for specific years (not trends) | ZhangHirsch2019 |
| LOADEST AMLE (`wq.load.loadest_amle`) | Shorter records; comparison with published LOADEST loads | Runkel2004, Cohn1989 |
| Flow normalization, stationary or generalized (`wq.fn.stationary`, `wq.fn.generalized`) | Generalized when discharge itself trends | Hirsch2010, Choquette2019 |
| Trend between years or groups (`wq.trend.wrtds_pairs`, `wq.trend.wrtds_groups`) | Change split into C-Q and discharge components | Hirsch2010, Choquette2019 |
| Bootstrap bands and test (`wq.fn.ci_bootstrap`, `wq.trend.wrtds_bootstrap`) | Intervals, p-values and trend likelihoods | Hirsch2015ci |
| Flow adjustment (`wq.flow_adjust.lowess`, `wq.flow_adjust.loglinear`) then `trend.seasonal_kendall` | Too few samples for WRTDS | Hirsch1991, Helsel2020, HirschSlack1984 |
| Censored trends (`wq.trend.ats_censored`, `wq.trend.seasonal_kendall_censored`) | Nondetects with one or more detection limits | Akritas1995, Helsel2012 |
| Nondetect statistics (`wq.censored.kaplan_meier`, `wq.censored.ros`, `wq.censored.mle`) | Kaplan-Meier by default; ROS for small n; MLE when lognormal fits | KaplanMeier1958, HelselCohn1988, Helsel2012 |
| Flux bias (`wq.diag.flux_bias`); yield (`wq.yield.area_normalized`) | Every WRTDS fit; comparing basins of different size | HirschDeCicco2015 |
| Sediment rating (`wq.sed.loglog_smearing`, `wq.sed.ferguson`, `wq.sed.nls_power`) | Smearing by default; Ferguson with normal residuals; NLS avoids retransformation | Duan1983, Ferguson1986, Asselman2000 |
| Surrogate regression (`wq.surrogate.ols_log`, `wq.surrogate.mlr_discharge`) | Continuous SSC or nutrients from turbidity or conductance | Rasmussen2009, Duan1983 |
| Metabolism (`wq.metab.mle`, `wq.metab.bayes`, `wq.metab.night_regression`) | Bayes with K600 pooled on discharge when MLE shows K600–ER equifinality | Odum1956, Appling2018equifinality, Appling2018metab |
| DO saturation (`wq.dosat.garcia_benson`, `wq.dosat.weiss`) | Garcia–Gordon by default; Weiss for older comparisons | GarciaGordon1992, BensonKrause1984, Weiss1970 |
| Air-water temperature (`wq.temp.linear`, `wq.temp.logistic`) | Thermal sensitivity; Mohseni curve when warm weeks flatten | StefanPreudhomme1993, Kelleher2012, Mohseni1998 |
| Criteria (`wq.criteria.raw_exceedance`, `wq.criteria.binomial`, `wq.criteria.duration_frequency`) | 10 % rule; binomial test; acute and chronic aquatic-life criteria | Smith2001, Stephan1985 |
| Figures (`wq.fig.wrtds_contours`, `wq.fig.conc_q`) | WRTDS surface; C-Q scatter with censored values | HirschDeCicco2015 |

No tool yet: all hysteresis indices (`wq.hyst.lloyd`, `wq.hyst.zuecco`, `wq.hyst.vaughan`), so `waterquality.cq.hysteresis` cannot run; Beale ratio (`wq.load.beale_ratio`); composite loads (`wq.load.composite`); air2stream (`wq.temp.air2stream`, Toffolon2015); `fetch.sparrow` has no method. Follow step 4 of CLAUDE.md.

## Data and checks
- Samples keep value, unit, detection condition and remark; canonical units are mg L-1 for concentrations and kg d-1 for loads. Keep nondetects as censored values with their detection limit, never as zero or half the limit.
- Pair samples with daily discharge of the same date; WRTDS needs `min_samples_wrtds` (about 100 samples spread over time and discharge), tested by `qaqc.completeness`.
- `loglinear_cq` → `stats.normality`; `positive_values` → `qaqc.range`; C-Q, sediment and air-water fits need `min_length_20`. Metabolism needs `equally_spaced`, `complete` diel oxygen and temperature.
- Check `waterquality.loads.diagnostics`: a flux bias statistic beyond about ±0.1 means the load model is biased.

## Reporting
- Site, constituent and parameter code, sample count and censored fraction, period, water year, discharge source.
- Loads and yields per water year with flux bias; flow-normalized change in percent and in mg L-1 or kg yr-1, its C-Q and discharge components, and bootstrap intervals or likelihood.
- Model and smearing or bias-correction factor for rating and surrogate regressions, with R2 and standard error.
- Metabolism: daily GPP and ER (g O2 m-2 d-1), K600, model and depth source. Criteria: criterion, averaging period, exceedance count, n and decision rule.

## Pitfalls
- Annual loads from WRTDS track discharge; report trends on flow-normalized values, not on annual loads.
- Retransforming log regressions without smearing or a bias correction underestimates loads.
- Substituting half the detection limit biases means and trends, worst with changing detection limits.
- Daily-mean discharge hides storm hysteresis; C-Q loops need subdaily pairs.
- ATTAINS decisions follow each state's methods and cycles; do not compare impairment counts across states as measurements.
