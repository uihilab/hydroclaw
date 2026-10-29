# Facts for: Coastal Storm Surge & Compound Flooding

Everything here comes from the study's run records. Draft the Study area and data, Methods and Results sections from it only: every number in them must appear here (converted to the study's units where a figure or table shows them), cite with the keys given, and describe methods as a paper does (what was done and why, the package and its citation), not where scripts or records are stored.

Units for the text, tables and figures: US customary (ft, ft³/s, in, mi²). Values below are as the scripts recorded them; the unit is in each name (m, cfs, cms, km2).

Period: 1990-01-01 to 2023-12-31.

## Questions

- **Q1** (question): At Galveston Bay, how large are storm-surge extremes and how often do high surge and Trinity River discharge occur together?
- **Q2** (question): At Pensacola Bay, how large are storm-surge extremes and how often do high surge and Escambia River discharge occur together?
- **Q3** (synthesis): Across the study's estuaries, how do surge extremes, their dependence on river discharge, its timing and the storms behind them compare?
- **Q4** (question): At Apalachicola Bay, how large are storm-surge extremes and how often do high surge and Apalachicola River discharge occur together?

## Places

| id | kind | name | lat | lon | basin km² |
|---|---|---|---|---|---|
| 08066500 | USGS gage | Trinity Rv at Romayor, TX | 30.43 | -94.85 | 44,457 |
| 02375500 | USGS gage | ESCAMBIA RIVER NEAR CENTURY, FL | 30.97 | -87.23 | 9,945 |
| 02359170 | USGS gage | APALACHICOLA RIVER NR SUMATRA,FLA. | 29.95 | -85.02 | 49,806 |
| 8771450 | NOAA tide station | Galveston Pier 21 | 29.31 | -94.79 |  |
| 8729840 | NOAA tide station | Pensacola | 30.4 | -87.21 |  |
| 8728690 | NOAA tide station | Apalachicola | 29.72 | -84.98 |  |

## Datasets

| dataset | source | request | version | retrieved | records | used by |
|---|---|---|---|---|---|---|
| coops_8728690_hourly-height_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product hourly_height, start 1990-01-01, station 8728690, units metric | v1 | 2026-10-29 |  | q4/water_level |
| coops_8728690_predictions_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product predictions, start 1990-01-01, station 8728690, units metric | v1 | 2026-10-29 |  | q4/tide |
| coops_8729840_hourly-height_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product hourly_height, start 1990-01-01, station 8729840, units metric | v1 | 2026-10-29 |  | q2/water_level |
| coops_8729840_predictions_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product predictions, start 1990-01-01, station 8729840, units metric | v1 | 2026-10-29 |  | q2/tide |
| coops_8771450_hourly-height_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product hourly_height, start 1990-01-01, station 8771450, units metric | v1 | 2026-10-29 |  | q1/water_level |
| coops_8771450_predictions_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product predictions, start 1990-01-01, station 8771450, units metric | v1 | 2026-10-29 |  | q1/tide |
| storm_tracks_1990-01-01_2023-12-31_c7628f | fetch.storm_tracks | basin atlantic, end 2023-12-31, start 1990-01-01 | v1 | 2026-10-29 |  | q1/storms, q2/storms, q4/storms |
| streamflow-daily_02359170_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site 02359170, start 1990-01-01 | v1 | 2026-10-29 |  | q4/flow |
| streamflow-daily_02375500_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site 02375500, start 1990-01-01 | v1 | 2026-10-29 |  | q2/flow |
| streamflow-daily_08066500_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site 08066500, start 1990-01-01 | v1 | 2026-10-29 |  | q1/flow |
| streamflow-daily_scope.site_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site {scope.site}, start 1990-01-01 | None |  |  | q1/flow |

## Methods

### NOAA CO-OPS API client

Request the product for the station and period from the CO-OPS Data API (datagetter) in metric units and GMT, in blocks within the API's per-request limits; constituents and datums come from the Metadata API.

- Implementation: `noaa_coops.Station.get_data` (noaa-coops 1.0.0)
- References: @NOAACOOPS
- Used in: q1/tide, q1/water_level, q2/tide, q2/water_level, q4/tide, q4/water_level

### Skew surge per tidal cycle

Find each predicted high water; take the maximum observed level within the same tidal cycle (within the search window); skew surge is observed maximum minus predicted high water, recorded with the predicted high water.

- Implementation: `hatyan.calc_HWLW` (hatyan 2.14.0)
- References: @Williams2016, @PughWoodworth2014
- Used in: q1/surge, q2/surge, q4/surge

### Annual maximum skew surge (years with < 90% coverage excluded)



- Implementation: — (pandas 3.0.6)
- References: —
- Used in: q1/annual_max, q2/annual_max, q4/annual_max

### GEV by maximum likelihood with bootstrap intervals

Fit the GEV by maximum likelihood; return levels are GEV quantiles at 1 - 1/T. Confidence limits are percentiles of the return levels refitted to n_boot resamples of the block maxima.

- Implementation: `scipy.stats.genextreme.fit` (scipy 1.18.1)
- References: @Coles2001, @Efron1979
- Used in: q1/surge_levels, q2/surge_levels, q4/surge_levels

### USGS Streamflow Fetch

Streamflow at USGS gage USGS-08066500 (Trinity Rv at Romayor, TX; drainage area 44,512 km²) was retrieved from the USGS National Water Information System [@USGS_NWIS] through the USGS Water Data OGC API.

- Implementation: —
- References: @USGS_NWIS
- Used in: q1/flow, q2/flow, q4/flow

### Daily maximum skew surge paired with daily discharge on common dates



- Implementation: — (pandas 3.0.6)
- References: —
- Used in: q1/pairs, q2/pairs, q4/pairs

### Tail-dependence coefficients chi and chi-bar

Transform both margins to uniform by ranks; estimate chi(u) = P(V > u | U > u) and chi-bar(u) over high quantiles u with confidence bands; chi tending to a positive limit indicates asymptotic dependence and chi-bar tending to 1 otherwise; joint exceedance probabilities at high quantiles follow from chi.

- Implementation: `evd::chiplot` (evd 2.3.7.1)
- References: @Coles1999
- Used in: q1/chi_curve, q1/dependence, q2/chi_curve, q2/dependence, q4/chi_curve, q4/dependence

### Bivariate parametric copula fit and selection by AIC

Transform both margins to pseudo-observations by ranks (or fitted marginal distributions); fit each candidate one-parameter or two-parameter copula family by maximum (pseudo-)likelihood; select by AIC or BIC and check fit with the Cramer-von Mises goodness-of-fit test on the empirical copula.

- Implementation: `VineCopula::BiCopSelect` (VineCopula 2.6.1)
- References: @GenestFavre2007, @Nelsen2006
- Used in: q1/joint, q2/joint, q4/joint

### Sample cross-correlation function

Compute the correlation between x(t+k) and y(t) for lags -max_lag..max_lag with the standard biased estimator; approximate 95 % limits ±1.96/sqrt(n) apply to white-noise series.

- Implementation: `stats::ccf` (stats 4.6.0)
- References: @Box2008
- Used in: q1/lags, q2/lags, q4/lags

### NHC HURDAT2 best tracks

Download the National Hurricane Center's HURDAT2 best-track file for the basin and parse each storm's header (identifier, name) and its six-hourly fixes (time, status, latitude, longitude, maximum sustained wind, minimum pressure), keeping storms in the period.

- Implementation: `pandas.read_csv` (pandas 3.0.6)
- References: @Landsea2013
- Used in: q1/storms, q2/storms, q4/storms

### Attribution by distance and time window

For each event date, find the tropical cyclone fixes within a set great-circle distance of the place and a set number of days of the event; attribute the event to the storm whose track passed closest, recording its name, the distance and its intensity at closest approach, and leave events with no such storm unattributed.

- Implementation: `pandas.merge_asof` (pandas 3.0.6)
- References: @Landsea2013
- Used in: q1/events, q2/events, q4/events

### Monthly occurrence and circular seasonality statistics

Count events by calendar month; express each event date as an angle on the annual circle and compute the mean date of occurrence and the concentration of occurrence (the mean resultant length, from 0 for events spread evenly through the year to 1 for events on a single date).

- Implementation: `pandas.DataFrame.groupby` (pandas 3.0.6)
- References: @Burn1997
- Used in: q1/seasonality, q2/seasonality, q4/seasonality

### Study Area Map

Gage and basin locations from the USGS NLDI, tide stations from the NOAA CO-OPS metadata API; Natural Earth basemap via cartopy

- Implementation: —
- References: @USGS_NLDI, @NOAACOOPS
- Used in: q1/study_map, q3/study_map

### Data Overview

Record length, sampling interval, completeness over the study period and gaps of each dataset version

- Implementation: —
- References: —
- Used in: q1/data_overview, q3/data_overview

### Surge return levels and 95% confidence intervals



- Implementation: — (matplotlib 3.11.2)
- References: —
- Used in: q3/dependence_comparison, q3/event_comparison, q3/surge_comparison, q3/timing_comparison

### Run Python method script

Method script against an established package (see method_id and packages in the run record)

- Implementation: —
- References: —
- Used in: q1/hydro-run-python

## Analysis decisions

- Prepared three estuary plans for user execution only: q1 Galveston Bay (8771450/08066500), q2 Pensacola Bay (8729840/02375500), q4 Apalachicola Bay (8728690/02359170), 1990-01-01 through 2023-12-31; confirmed scope with default US customary reporting units. GEV uses SciPy MLE with 1000 parametric bootstrap replicates and 95% percentile intervals. Copula componentwise annual maxima measure same-year co-exceedance; same-day compound events are separate. Automatically created q3 synthesis awaits upstream results. — User requested the workflow recipe and required scripts for three estuaries, stopping before analysis execution. SciPy is an established recipe alternative that provides numerical uncertainty tables.
- (q3) Prepared q3 synthesis with four saved matplotlib scripts consuming q1, q2 and q4 outputs through cross-question references. Figures compare GEV surge return levels, daily surge–discharge observations, annual AND/OR co-exceedance return periods, lag correlations, monthly exceedance fractions, circular seasonal concentration, and attributed extreme events; tables retain source question and file provenance. Map and data overview retained. Plan reports ready; no synthesis execution requested or performed. — User requested scripts and a ready synthesis plan, stopping before execution. Preserve upstream uncertainty intervals and distinguish annual componentwise co-exceedance from same-day compound events. Exclude saved chi/chi-bar curves pending an upstream output-column audit: inspected tables contain estimates outside their labelled confidence limits. No upstream results were modified.
- (q3) Re-planned q3 after the timing_comparison FigureRuleError in .hydroclaw/runs/2026-10-29T15-32-09-623Z_hydro-run-python.json. All three timing canvases are taller and their dimensionless y-axis labels are wrapped. Retained shared axes, original data and uncertainty intervals, captions, and finalize_figure enforcement. Preserved the other synthesis scripts and one map/data-overview pair. Plan ready; not executed. — The monthly figure's long vertical y-axis label ran off the canvas. Wrapping the labels and increasing height addresses this layout failure and the similar unexecuted seasonal-concentration label. User requested fixes and re-planning only; rendering and figure-rule validation await Run plan.

## Results

### Q1: At Galveston Bay, how large are storm-surge extremes and how often do high surge and Trinity River discharge occur together?

#### Skew surge of each tidal cycle (surge)

Key results: cycles = 18,187; valid cycles = 18,186.

#### GEV return levels of skew surge with profile-likelihood limits (surge_levels)

Key results: n years = 34; bootstrap successes = 1000; confidence = 0.95; caution = Return periods exceeding record length are extrapolations.

#### Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles (dependence)

Key results: paired days = 12,223; confidence = 0.95.

#### Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods (joint)

Key results: years = 34; family = 0; par = 0; par2 = 0; AIC = 0; bootstrap successes = 500.

#### Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive) (lags)

Key results: confidence = 0.95; positive lag = Discharge follows surge.

#### Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals (chi_curve)

Key results: paired days = 12,223; confidence = 0.95.

#### Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days (events)

Key results: events = 67; station = 8771450; surge threshold m = 0.39; discharge threshold m3s = 1,141.

#### Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles) (seasonality)

Key results: quantile = 0.95; confidence = 0.95; bootstrap = 500 calendar-year block resamples; occurrence = Exceedance days; monthly fractions normalized by paired observed days.

#### Map of the study area: gauges, stations and basins, with a locator (study_map)

| id | kind | name | lat | lon | basin_mi2 |
|---|---|---|---|---|---|
| 08066500 | USGS gage | Trinity Rv at Romayor, TX | 30.43 | -94.85 | 17,165 |
| 02375500 | USGS gage | ESCAMBIA RIVER NEAR CENTURY, FL | 30.97 | -87.23 | 3,840 |
| 02359170 | USGS gage | APALACHICOLA RIVER NR SUMATRA,FLA. | 29.95 | -85.02 | 19,230 |
| 8771450 | NOAA tide station | Galveston Pier 21 | 29.31 | -94.79 | None |
| 8729840 | NOAA tide station | Pensacola | 30.4 | -87.21 | None |
| 8728690 | NOAA tide station | Apalachicola | 29.72 | -84.98 | None |

: Map of the study area: gauges, stations and basins, with a locator

Figure `fig-q1-study-map`: embed as `![<caption>](../../Analysis/q1/study_map/study_map.png){#fig-q1-study-map}`

#### Record length, coverage and gaps of every dataset (data_overview)

| label | source | interval | first | last | records | completeness_pct | longest_gap_days | version | retrieved | questions |
|---|---|---|---|---|---|---|---|---|---|---|
| Q1  08066500 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,418 | 100 | 0 | v1 | 2026-10-29 | q1 |
| Q1  8771450 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,245 | 99.7 | 1 | v1 | 2026-10-29 | q1 |
| Q1  8771450 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,250 | 99.7 | 1 | v1 | 2026-10-29 | q1 |
| Q1  storm_tracks_1990-01-01_2023-12-31_c7628f storm tracks | fetch.storm_tracks | daily | 1990-05-24 | 2023-10-31 | 16,962 | 34.1 | 282.8 | v1 | 2026-10-29 | q1, q2, q4 |

: Record length, coverage and gaps of every dataset

Figure `fig-q1-data-overview`: embed as `![<caption>](../../Analysis/q1/data_overview/data_coverage.png){#fig-q1-data-overview}`

### Q2: At Pensacola Bay, how large are storm-surge extremes and how often do high surge and Escambia River discharge occur together?

#### Skew surge of each tidal cycle (surge)

Key results: cycles = 12,781; valid cycles = 12,450.

#### GEV return levels of skew surge with profile-likelihood limits (surge_levels)

Key results: n years = 32; bootstrap successes = 1000; confidence = 0.95; caution = Return periods exceeding record length are extrapolations.

#### Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles (dependence)

Key results: paired days = 11,761; confidence = 0.95.

#### Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods (joint)

Key results: years = 31; family = 4; par = 1.411; par2 = 0; AIC = -3.627; bootstrap successes = 500.

#### Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive) (lags)

Key results: confidence = 0.95; positive lag = Discharge follows surge.

#### Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals (chi_curve)

Key results: paired days = 11,761; confidence = 0.95.

#### Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days (events)

Key results: events = 58; station = 8729840; surge threshold m = 0.304; discharge threshold m3s = 501.2.

#### Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles) (seasonality)

Key results: quantile = 0.95; confidence = 0.95; bootstrap = 500 calendar-year block resamples; occurrence = Exceedance days; monthly fractions normalized by paired observed days.

### Q3: Across the study's estuaries, how do surge extremes, their dependence on river discharge, its timing and the storms behind them compare?

#### Surge return levels and 95% confidence intervals (surge_comparison)

Figure `fig-q3-surge-comparison`: embed as `![<caption>](../../Analysis/q3/surge_comparison/surge_return_levels.csv){#fig-q3-surge-comparison}`

#### Daily joint observations and annual componentwise AND/OR return periods with saved 95% intervals (dependence_comparison)

Figure `fig-q3-dependence-comparison`: embed as `![<caption>](../../Analysis/q3/dependence_comparison/annual_joint_return_periods.csv){#fig-q3-dependence-comparison}`

#### Lag correlations and seasonal occurrence with existing confidence intervals (timing_comparison)

Figure `fig-q3-timing-comparison`: embed as `![<caption>](../../Analysis/q3/timing_comparison/lag_correlations.csv){#fig-q3-timing-comparison}`

#### Attributed extreme-event timeline and cross-estuary event table (event_comparison)

Figure `fig-q3-event-comparison`: embed as `![<caption>](../../Analysis/q3/event_comparison/attributed_events.csv){#fig-q3-event-comparison}`

#### Map of the study area: gauges, stations and basins, with a locator (study_map)

| id | kind | name | lat | lon | basin_mi2 |
|---|---|---|---|---|---|
| 08066500 | USGS gage | Trinity Rv at Romayor, TX | 30.43 | -94.85 | 17,165 |
| 02375500 | USGS gage | ESCAMBIA RIVER NEAR CENTURY, FL | 30.97 | -87.23 | 3,840 |
| 02359170 | USGS gage | APALACHICOLA RIVER NR SUMATRA,FLA. | 29.95 | -85.02 | 19,230 |
| 8771450 | NOAA tide station | Galveston Pier 21 | 29.31 | -94.79 | None |
| 8729840 | NOAA tide station | Pensacola | 30.4 | -87.21 | None |
| 8728690 | NOAA tide station | Apalachicola | 29.72 | -84.98 | None |

: Map of the study area: gauges, stations and basins, with a locator

Figure `fig-q3-study-map`: embed as `![<caption>](../../Analysis/q1/study_map/study_map.png){#fig-q3-study-map}`

#### Record length, coverage and gaps of every dataset (data_overview)

| label | source | interval | first | last | records | completeness_pct | longest_gap_days | version | retrieved | questions |
|---|---|---|---|---|---|---|---|---|---|---|
| Q1  08066500 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,418 | 100 | 0 | v1 | 2026-10-29 | q1 |
| Q1  8771450 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,245 | 99.7 | 1 | v1 | 2026-10-29 | q1 |
| Q1  8771450 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,250 | 99.7 | 1 | v1 | 2026-10-29 | q1 |
| Q1  storm_tracks_1990-01-01_2023-12-31_c7628f storm tracks | fetch.storm_tracks | daily | 1990-05-24 | 2023-10-31 | 16,962 | 34.1 | 282.8 | v1 | 2026-10-29 | q1, q2, q4 |
| Q2  02375500 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,418 | 100 | 0 | v1 | 2026-10-29 | q2 |
| Q2  8729840 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 289,764 | 97.2 | 111.5 | v1 | 2026-10-29 | q2 |
| Q2  8729840 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,250 | 99.7 | 1 | v1 | 2026-10-29 | q2 |
| Q4  02359170 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,412 | 100 | 3 | v1 | 2026-10-29 | q4 |
| Q4  8728690 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 294,477 | 98.8 | 46.3 | v1 | 2026-10-29 | q4 |
| Q4  8728690 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,250 | 99.7 | 1 | v1 | 2026-10-29 | q4 |

: Record length, coverage and gaps of every dataset

Figure `fig-q3-data-overview`: embed as `![<caption>](../../Analysis/q3/data_overview/data_coverage.png){#fig-q3-data-overview}`

### Q4: At Apalachicola Bay, how large are storm-surge extremes and how often do high surge and Apalachicola River discharge occur together?

#### Skew surge of each tidal cycle (surge)

Key results: cycles = 22,801; valid cycles = 22,585.

#### GEV return levels of skew surge with profile-likelihood limits (surge_levels)

Key results: n years = 34; bootstrap successes = 1000; confidence = 0.95; caution = Return periods exceeding record length are extrapolations.

#### Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles (dependence)

Key results: paired days = 12,202; confidence = 0.95.

#### Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods (joint)

Key results: years = 34; family = 0; par = 0; par2 = 0; AIC = 0; bootstrap successes = 500.

#### Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive) (lags)

Key results: confidence = 0.95; positive lag = Discharge follows surge.

#### Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals (chi_curve)

Key results: paired days = 12,202; confidence = 0.95.

#### Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days (events)

Key results: events = 78; station = 8728690; surge threshold m = 0.333; discharge threshold m3s = 1,430.

#### Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles) (seasonality)

Key results: quantile = 0.95; confidence = 0.95; bootstrap = 500 calendar-year block resamples; occurrence = Exceedance days; monthly fractions normalized by paired observed days.

## References available

- @Box2008: Box et al. (2008). Time Series Analysis
- @Burn1997: Burn (1997). Catchment similarity for regional flood frequency analysis using seasonality measures
- @Coles1999: Coles et al. (1999). Dependence Measures for Extreme Value Analyses
- @Coles2001: Coles (2001). An Introduction to Statistical Modeling of Extreme Values
- @Efron1979: Efron (1979). Bootstrap Methods: Another Look at the Jackknife
- @GenestFavre2007: Genest and Favre (2007). Everything You Always Wanted to Know about Copula Modeling but Were Afraid to Ask
- @Landsea2013: Landsea and Franklin (2013). Atlantic hurricane database uncertainty and presentation of a new database format
- @NOAACOOPS: NOAA Center for Operational Oceanographic Products and Services. (2024). CO-OPS Data API and Metadata API. NOAA National Ocean Service.
- @Nelsen2006: ? (2006). An Introduction to Copulas
- @PughWoodworth2014: Pugh and Woodworth (2014). Sea-Level Science
- @USGS_NLDI: U.S. Geological Survey. (n.d.). Hydro Network-Linked Data Index (NLDI). USGS Water Data for the Nation blog.
- @USGS_NWIS: U.S. Geological Survey (2016). National Water Information System data available on the World Wide Web ({USGS} Water Data for the Nation)
- @Williams2016: Williams et al. (2016). Tide and skew surge independence: New insights for flood risk
