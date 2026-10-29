# Facts for: Coastal Storm Surge & Compound Flooding

Everything here comes from the study's run records. Draft the Study area and data, Methods and Results sections from it only: every number in them must appear here (converted to the study's units where a figure or table shows them), cite with the keys given, and describe methods as a paper does (what was done and why, the package and its citation), not where scripts or records are stored.

Units for the text, tables and figures: US customary (ft, ft³/s, in, mi²). Values below are as the scripts recorded them; the unit is in each name (m, cfs, cms, km2).

Period: 1990-01-01 to 2023-12-31.

## Questions

- **Q1** (question): How large are storm-surge extremes in Galveston Bay (NOAA tide gauge 8771450), and how often do high surge and high Trinity River discharge (USGS gage 08066500 at Romayor) occur together?
- **Q2** (question): How large are storm-surge extremes in Pensacola Bay (NOAA tide gauge 8729840), and how often do high surge and high Escambia River discharge (USGS gage 02375500 near Century) occur together?
- **Q3** (question): How large are storm-surge extremes in Apalachicola Bay (NOAA tide gauge 8728690), and how often do high surge and high Apalachicola River discharge (USGS gage 02359170 near Sumatra) occur together?
- **Q4** (synthesis): Across the study's estuaries, how do surge extremes, their dependence on river discharge, its timing and the storms behind them compare?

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
| coops_8728690_hourly-height_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product hourly_height, start 1990-01-01, station 8728690, units metric | v1 | 2026-10-29 | 294,477 | q3/water_level |
| coops_8728690_predictions_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product predictions, start 1990-01-01, station 8728690, units metric | v1 | 2026-10-29 | 2,972,194 | q3/tide |
| coops_8729840_hourly-height_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product hourly_height, start 1990-01-01, station 8729840, units metric | v1 | 2026-10-29 | 289,764 | q2/water_level |
| coops_8729840_predictions_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product predictions, start 1990-01-01, station 8729840, units metric | v1 | 2026-10-29 | 2,972,194 | q2/tide |
| coops_8771450_hourly-height_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product hourly_height, start 1990-01-01, station 8771450, units metric | v1 | 2026-10-29 | 297,245 | q1/water_level |
| coops_8771450_predictions_1990-01-01_2023-12-31_7a1107 | fetch.coops | datum MSL, end 2023-12-31, product predictions, start 1990-01-01, station 8771450, units metric | v1 | 2026-10-29 | 2,972,194 | q1/tide |
| storm_tracks_1990-01-01_2023-12-31_c7628f | fetch.storm_tracks | basin atlantic, end 2023-12-31, start 1990-01-01 | v1 | 2026-10-29 |  | q1/storms, q2/storms, q3/storms |
| streamflow-daily_02359170_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site 02359170, start 1990-01-01 | v1 | 2026-10-29 |  | q3/flow |
| streamflow-daily_02375500_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site 02375500, start 1990-01-01 | v1 | 2026-10-29 |  | q2/flow |
| streamflow-daily_08066500_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site 08066500, start 1990-01-01 | v1 | 2026-10-29 |  | q1/flow |
| streamflow-daily_scope.site_daily_1990-01-01_2023-12-31 | fetch.streamflow.daily | end 2023-12-31, product daily, site {scope.site}, start 1990-01-01 | None |  |  | q1/flow |

## Methods

### NOAA CO-OPS API client

Request the product for the station and period from the CO-OPS Data API (datagetter) in metric units and GMT, in blocks within the API's per-request limits; constituents and datums come from the Metadata API.

- Implementation: `noaa_coops.Station.get_data` (noaa-coops 1.0.0)
- References: @NOAACOOPS
- Used in: q1/tide, q1/water_level, q2/tide, q2/water_level, q3/tide, q3/water_level

### Skew surge per tidal cycle

Find each predicted high water; take the maximum observed level within the same tidal cycle (within the search window); skew surge is observed maximum minus predicted high water, recorded with the predicted high water.

- Implementation: `hatyan.calc_HWLW` (hatyan 2.14.0)
- References: @Williams2016, @PughWoodworth2014
- Used in: q1/surge, q2/surge, q3/surge

### Annual maximum skew surge (years with < 90% coverage excluded)



- Implementation: — (pandas 3.0.6)
- References: —
- Used in: q1/annual_max, q2/annual_max, q3/annual_max

### GEV by maximum likelihood with profile-likelihood intervals

Fit the GEV location, scale and shape by maximizing the likelihood of the block maxima; return levels are GEV quantiles at non-exceedance probability 1 - 1/T. Confidence limits for each return level come from the profile likelihood, re-parameterizing the model in terms of that return level and inverting the chi-squared(1) likelihood-ratio test.

- Implementation: `ismev::gev.prof` (ismev 1.43)
- References: @Jenkinson1955, @Coles2001, @GillelandKatz2016
- Used in: q1/surge_levels, q2/surge_levels, q3/surge_levels

### USGS Streamflow Fetch

Streamflow at USGS gage USGS-08066500 (Trinity Rv at Romayor, TX; drainage area 44,512 km²) was retrieved from the USGS National Water Information System [@USGS_NWIS] through the USGS Water Data OGC API.

- Implementation: —
- References: @USGS_NWIS
- Used in: q1/flow, q2/flow, q3/flow

### Daily maximum skew surge paired with daily discharge on common dates



- Implementation: — (pandas 3.0.6)
- References: —
- Used in: q1/pairs, q2/pairs, q3/pairs

### Tail-dependence coefficients chi and chi-bar

Transform both margins to uniform by ranks; estimate chi(u) = P(V > u | U > u) and chi-bar(u) over high quantiles u with confidence bands; chi tending to a positive limit indicates asymptotic dependence and chi-bar tending to 1 otherwise; joint exceedance probabilities at high quantiles follow from chi.

- Implementation: `evd::chiplot` (evd 2.3.7.1)
- References: @Coles1999
- Used in: q1/chi_curve, q1/dependence, q2/chi_curve, q2/dependence, q3/chi_curve, q3/dependence

### Bivariate parametric copula fit and selection by AIC

Transform both margins to pseudo-observations by ranks (or fitted marginal distributions); fit each candidate one-parameter or two-parameter copula family by maximum (pseudo-)likelihood; select by AIC or BIC and check fit with the Cramer-von Mises goodness-of-fit test on the empirical copula.

- Implementation: `VineCopula::BiCopSelect` (VineCopula 2.6.1)
- References: @GenestFavre2007, @Nelsen2006
- Used in: q1/joint, q2/joint, q3/joint

### Sample cross-correlation function

Compute the correlation between x(t+k) and y(t) for lags -max_lag..max_lag with the standard biased estimator; approximate 95 % limits ±1.96/sqrt(n) apply to white-noise series.

- Implementation: `stats::ccf` (stats 4.6.0)
- References: @Box2008
- Used in: q1/lags, q2/lags, q3/lags

### NHC HURDAT2 best tracks

Download the National Hurricane Center's HURDAT2 best-track file for the basin and parse each storm's header (identifier, name) and its six-hourly fixes (time, status, latitude, longitude, maximum sustained wind, minimum pressure), keeping storms in the period.

- Implementation: `pandas.read_csv` (pandas 3.0.6)
- References: @Landsea2013
- Used in: q1/storms, q2/storms, q3/storms

### Attribution by distance and time window

For each event date, find the tropical cyclone fixes within a set great-circle distance of the place and a set number of days of the event; attribute the event to the storm whose track passed closest, recording its name, the distance and its intensity at closest approach, and leave events with no such storm unattributed.

- Implementation: `pandas.merge_asof` (pandas 3.0.6)
- References: @Landsea2013
- Used in: q1/events, q2/events, q3/events

### Monthly occurrence and circular seasonality statistics

Count events by calendar month; express each event date as an angle on the annual circle and compute the mean date of occurrence and the concentration of occurrence (the mean resultant length, from 0 for events spread evenly through the year to 1 for events on a single date).

- Implementation: `pandas.DataFrame.groupby` (pandas 3.0.6)
- References: @Burn1997
- Used in: q1/seasonality, q2/seasonality, q3/seasonality

### Comparison Figures

One panel per place on shared axes and scales, or one panel per quantity with the places in their own colours, in the publication style

- Implementation: —
- References: —
- Used in: q4/fig_dependence, q4/fig_events, q4/fig_joint, q4/fig_seasonality, q4/fig_surge_levels

### Study Area Map

Gage and basin locations from the USGS NLDI, tide stations from the NOAA CO-OPS metadata API; Natural Earth basemap via cartopy

- Implementation: —
- References: @USGS_NLDI, @NOAACOOPS
- Used in: q4/study_map

### Data Overview

Record length, sampling interval, completeness over the study period and gaps of each dataset version

- Implementation: —
- References: —
- Used in: q4/data_overview

### Assemble Manuscript

Deterministic assembly from run records; Quarto or python-docx/LaTeX rendering

- Implementation: —
- References: —
- Used in: q1/hydro-assemble-manuscript

## Results

### Q1: How large are storm-surge extremes in Galveston Bay (NOAA tide gauge 8771450), and how often do high surge and high Trinity River discharge (USGS gage 08066500 at Romayor) occur together?

#### Skew surge of each tidal cycle (surge)

Key results: n cycles = 18,307; max skew surge m = 2.808; p99 skew surge m = 0.52.

#### GEV return levels of skew surge with profile-likelihood limits (surge_levels)

Key results: location = 0.5774; scale = 0.1671; shape = -0.07843; rl 10yr m = 0.9222; rl 100yr m = 1.223; rl 100yr ci low m = 0.9844; rl 100yr ci high m = 3.944.

#### Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles (dependence)

Key results: chi 95 = 0.07641; chibar 95 = 0.167; chi 99 = 0.05391; chibar 99 = 0.2099; joint exceedance days 95 = 72; joint exceedance days 99 = 4; kendall tau = 0.09885; spearman rho = 0.1475.

#### Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods (joint)

Key results: copula family = Independence; aic = 0; kendall tau = 0; and rp 10yr = 100; and rp 100yr = 10,000.

#### Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive) (lags)

Key results: peak lag days = 3; peak r = 0.1729; r lag0 = 0.1271.

#### Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals (chi_curve)

Key results: chi 95 = 0.07429; chibar 95 = 0.1662.

#### Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days (events)

Key results: n annual max = 13; n annual max tc = 3; n compound events = 39; n compound tc = 3.

#### Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles) (seasonality)

Key results: surge mean doy = 14.5; surge concentration r = 0.2055; flow mean doy = 60; flow concentration r = 0.2748; compound mean doy = 48.3; compound concentration r = 0.2439; peak compound month = 5.

### Q2: How large are storm-surge extremes in Pensacola Bay (NOAA tide gauge 8729840), and how often do high surge and high Escambia River discharge (USGS gage 02375500 near Century) occur together?

#### Skew surge of each tidal cycle (surge)

Key results: n cycles = 12,505; max skew surge m = 1.706; p99 skew surge m = 0.45.

#### GEV return levels of skew surge with profile-likelihood limits (surge_levels)

Key results: location = 0.4989; scale = 0.1537; shape = 0.2575; rl 10yr m = 0.9675; rl 100yr m = 1.853; rl 100yr ci low m = 1.22; rl 100yr ci high m = 2.446.

#### Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles (dependence)

Key results: chi 95 = 0.05144; chibar 95 = 0.1321; chi 99 = 0.06355; chibar 99 = 0.2385; joint exceedance days 95 = 60; joint exceedance days 99 = 8; kendall tau = 0.08469; spearman rho = 0.1266.

#### Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods (joint)

Key results: copula family = Survival Clayton; aic = -5.415; kendall tau = 0.2906; and rp 10yr = 21.17; and rp 100yr = 229.8.

#### Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive) (lags)

Key results: peak lag days = 3; peak r = 0.2074; r lag0 = 0.09461.

#### Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals (chi_curve)

Key results: chi 95 = 0.05602; chibar 95 = 0.1341.

#### Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days (events)

Key results: n annual max = 33; n annual max tc = 11; n compound events = 33; n compound tc = 4.

#### Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles) (seasonality)

Key results: surge mean doy = 8.7; surge concentration r = 0.3277; flow mean doy = 51; flow concentration r = 0.5456; compound mean doy = 14.8; compound concentration r = 0.5158; peak compound month = 1.

### Q3: How large are storm-surge extremes in Apalachicola Bay (NOAA tide gauge 8728690), and how often do high surge and high Apalachicola River discharge (USGS gage 02359170 near Sumatra) occur together?

#### Skew surge of each tidal cycle (surge)

Key results: n cycles = 22,729; max skew surge m = 2.199; p99 skew surge m = 0.4827.

#### GEV return levels of skew surge with profile-likelihood limits (surge_levels)

Key results: location = 0.6377; scale = 0.2027; shape = 0.2669; rl 10yr m = 1.263; rl 100yr m = 2.471; rl 100yr ci low m = 1.611; rl 100yr ci high m = 3.251.

#### Tail dependence of surge and discharge (chi) and joint exceedance of their 95th and 99th percentiles (dependence)

Key results: chi 95 = 0.1076; chibar 95 = 0.2205; chi 99 = 0.07557; chibar 99 = 0.2714; joint exceedance days 95 = 90; joint exceedance days 99 = 9; kendall tau = 0.1345; spearman rho = 0.2.

#### Copula of annual surge and concurrent discharge maxima: joint AND/OR return periods (joint)

Key results: copula family = Independence; aic = 0; kendall tau = 0; and rp 10yr = 100; and rp 100yr = 10,000.

#### Cross-correlation of daily skew surge and discharge at lags of -10 to +10 days (discharge after surge positive) (lags)

Key results: peak lag days = 9; peak r = 0.2455; r lag0 = 0.2052.

#### Tail dependence chi(u) and chi-bar(u) over thresholds u = 0.80 to 0.995 with 95% intervals (chi_curve)

Key results: chi 95 = 0.1064; chibar 95 = 0.2194.

#### Annual surge maxima and compound days (both above their 95th percentiles, declustered to one per 3 days) attributed to tropical cyclones within 300 km and 2 days (events)

Key results: n annual max = 31; n annual max tc = 10; n compound events = 50; n compound tc = 0.

#### Monthly occurrence, mean date and concentration of surge extremes, discharge extremes and compound days (95th percentiles) (seasonality)

Key results: surge mean doy = 13.1; surge concentration r = 0.4484; flow mean doy = 58; flow concentration r = 0.6276; compound mean doy = 40.8; compound concentration r = 0.6869; peak compound month = 2.

### Q4: Across the study's estuaries, how do surge extremes, their dependence on river discharge, its timing and the storms behind them compare?

#### Skew-surge return levels with 95% intervals and the annual maxima, one panel per estuary on shared axes (fig_surge_levels)

Figure `fig-q4-fig-surge-levels`: embed as `![<caption>](../../Analysis/q4/fig_surge_levels/surge_return_levels.png){#fig-q4-fig-surge-levels}`

#### Tail dependence chi(u) with 95% intervals and the surge-discharge cross-correlation by lag, estuaries compared in each panel (fig_dependence)

Figure `fig-q4-fig-dependence`: embed as `![<caption>](../../Analysis/q4/fig_dependence/surge_discharge_dependence.png){#fig-q4-fig-dependence}`

#### Daily skew surge against discharge with the 95th and 99th percentile thresholds and the named storms of the joint extremes, one panel per estuary (fig_joint)

Figure `fig-q4-fig-joint`: embed as `![<caption>](../../Analysis/q4/fig_joint/surge_discharge_joint.png){#fig-q4-fig-joint}`

#### Monthly occurrence of surge extremes, discharge extremes and compound days, one panel per estuary (fig_seasonality)

Figure `fig-q4-fig-seasonality`: embed as `![<caption>](../../Analysis/q4/fig_seasonality/extremes_by_month.png){#fig-q4-fig-seasonality}`

#### Timeline of compound days and surge maxima with their storms at each estuary (fig_events)

Figure `fig-q4-fig-events`: embed as `![<caption>](../../Analysis/q4/fig_events/extreme_events_timeline.png){#fig-q4-fig-events}`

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

Figure `fig-q4-study-map`: embed as `![<caption>](../../Analysis/q4/study_map/study_map.png){#fig-q4-study-map}`

#### Record length, coverage and gaps of every dataset (data_overview)

| label | source | interval | first | last | records | completeness_pct | longest_gap_days | version | retrieved | questions |
|---|---|---|---|---|---|---|---|---|---|---|
| Q1  08066500 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,418 | 100 | 0 | v1 | 2026-10-29 | q1 |
| Q1  8771450 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 297,245 | 99.7 | 1 | v1 | 2026-10-29 | q1 |
| Q1  8771450 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 2,972,194 | 99.7 | 1 | v1 | 2026-10-29 | q1 |
| Q1  storm_tracks_1990-01-01_2023-12-31_c7628f storm tracks | fetch.storm_tracks | daily | 1990-05-24 | 2023-10-31 | 16,962 | 34.1 | 282.8 | v1 | 2026-10-29 | q1, q2, q3 |
| Q2  02375500 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,418 | 100 | 0 | v1 | 2026-10-29 | q2 |
| Q2  8729840 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 289,764 | 97.2 | 111.5 | v1 | 2026-10-29 | q2 |
| Q2  8729840 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 2,972,194 | 99.7 | 1 | v1 | 2026-10-29 | q2 |
| Q3  02359170 daily | fetch.streamflow.daily | daily | 1990-01-01 | 2023-12-31 | 12,412 | 100 | 3 | v1 | 2026-10-29 | q3 |
| Q3  8728690 hourly height | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 294,477 | 98.8 | 46.3 | v1 | 2026-10-29 | q3 |
| Q3  8728690 predictions | fetch.coops | hourly | 1990-01-01 | 2023-12-31 | 2,972,194 | 99.7 | 1 | v1 | 2026-10-29 | q3 |

: Record length, coverage and gaps of every dataset

Figure `fig-q4-data-overview`: embed as `![<caption>](../../Analysis/q4/data_overview/data_coverage.png){#fig-q4-data-overview}`

## References available

- @Box2008: Box et al. (2008). Time Series Analysis
- @Burn1997: Burn (1997). Catchment similarity for regional flood frequency analysis using seasonality measures
- @Coles1999: Coles et al. (1999). Dependence Measures for Extreme Value Analyses
- @Coles2001: Coles (2001). An Introduction to Statistical Modeling of Extreme Values
- @GenestFavre2007: Genest and Favre (2007). Everything You Always Wanted to Know about Copula Modeling but Were Afraid to Ask
- @GillelandKatz2016: Gilleland and Katz (2016). <b>extRemes</b>
                    2.0: An Extreme Value Analysis Package in
                    <i>R</i>
- @Jenkinson1955: Jenkinson (1955). The frequency distribution of the annual maximum (or minimum) values of meteorological elements
- @Landsea2013: Landsea and Franklin (2013). Atlantic hurricane database uncertainty and presentation of a new database format
- @NOAACOOPS: NOAA Center for Operational Oceanographic Products and Services. (2024). CO-OPS Data API and Metadata API. NOAA National Ocean Service.
- @Nelsen2006: ? (2006). An Introduction to Copulas
- @PughWoodworth2014: Pugh and Woodworth (2014). Sea-Level Science
- @USGS_NLDI: U.S. Geological Survey. (n.d.). Hydro Network-Linked Data Index (NLDI). USGS Water Data for the Nation blog.
- @USGS_NWIS: U.S. Geological Survey (2016). National Water Information System data available on the World Wide Web ({USGS} Water Data for the Nation)
- @Williams2016: Williams et al. (2016). Tide and skew surge independence: New insights for flood risk
