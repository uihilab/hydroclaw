# Example: Snowpack and snowmelt at Glen Cove (Pikes Peak) and Fountain Creek, Colorado

Analyze SWE trends from SNOTEL stations and SNODAS gridded product. Compute peak SWE dates and melt rates.

Run from the dashboard's snow-hydrology workflow: peak SWE, its date and the melt rate at SNOTEL 1057 (Glen Cove), with snowfall fraction, snow drought, rain-on-snow, and the lag to Fountain Creek streamflow (USGS 07103700), water years 2005–2026.

| | |
|---|---|
| Study area | Glen Cove (Pikes Peak) & Fountain Creek near Colorado Springs, CO |
| Site | 07103700 |
| Stations | 1057:CO:SNTL |
| Coordinates | 38.854722, -104.8775 |
| Bounding box | -105.1, 38.7726, -104.664, 38.9 |
| Period | 2004-10-01 to 2026-09-30 |
| Recipe | snowpack-trends |

## Questions

- **q1**: How have peak snow water equivalent, its date and the melt rate changed at this snow station?

## Last run

Pipeline `swarm-1794502470069-4a39ce`, started 2026-11-12 16:54 UTC: complete. 18 of 18 steps complete.

| Step | Skill | Status |
|---|---|---|
| swe | hydro-run-r | complete |
| metrics | hydro-run-python | complete |
| trend_peak | hydro-mann-kendall | complete |
| trend_timing | hydro-mann-kendall | complete |
| trend_melt | hydro-mann-kendall | complete |
| flow | hydro-fetch-usgs | complete |
| snowfall_frac | hydro-run-python | complete |
| snow_drought | hydro-run-python | complete |
| rain_on_snow | hydro-run-python | complete |
| snow_flow_lag | hydro-run-python | complete |
| flow_timing | hydro-run-r | complete |
| trend_max_melt | hydro-mann-kendall | complete |
| trend_season_len | hydro-mann-kendall | complete |
| trend_sfe_frac | hydro-run-python | complete |
| fig_swe_regime | hydro-run-python | complete |
| fig_melt_attribution | hydro-run-python | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| swe | station 1057:CO:SNTL; site_name glen cove; rows 8035; start 2004-10-01; end 2026-09-30; missing_days 0; elevation_m 3478 |
| metrics | rows 22; years_dropped_for_coverage 0 |
| trend_peak | variable peak_swe_mm; n_records 22; period 2005-09-30–2026-09-30; mann_kendall.tau -0.2121; mann_kendall.p_value 0.1759; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.1759 |
| trend_timing | variable peak_doy; n_records 22; period 2005-09-30–2026-09-30; mann_kendall.tau -0.29; mann_kendall.p_value 0.06253; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.06253 |
| trend_melt | variable melt_rate_mm_day; n_records 22; period 2005-09-30–2026-09-30; mann_kendall.tau -0.2468; mann_kendall.p_value 0.1143; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.1143 |
| flow | site USGS-07103700; parameter_code 00060 |
| snowfall_frac | rows 22; mean_snowfall_fraction 0.482; years_dropped_for_coverage 0 |
| snow_drought | rows 22; assessment 04-01; base_period 1990-10-01–2020-09-30; base_years 16 |
| rain_on_snow | criterion musselman2018; min_melt_fraction 0.2; ros_days 6; swe_on previous day |
| snow_flow_lag | rows 22; quantile 0.9; median_lag_days 27.88 |
| flow_timing | rows 70 |
| trend_max_melt | variable max_3day_melt_mm; n_records 22; period 2005-09-30–2026-09-30; mann_kendall.tau -0.2684; mann_kendall.p_value 0.0848; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.0848 |
| trend_season_len | variable season_length_days; n_records 22; period 2005-09-30–2026-09-30; mann_kendall.tau -0.013; mann_kendall.p_value 0.955; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.955 |
| trend_sfe_frac | trend no trend; p 0.1759; Tau -0.2121; slope -0.004505; intercept 0.5436 |
| fig_swe_regime | n_years 22; mean_peak_swe_mm 168.9; mean_melt_rate_mm_day 8.966 |
| fig_melt_attribution | mean_snowfall_fraction 0.4817; mean_lag_days 11.37; total_ros_days 6 |
| study_map | (files only) |
| data_overview | n_datasets 1; min_completeness_pct 99.3 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/fig_melt_attribution/melt_attribution_coupling.png](Analysis/q1/fig_melt_attribution/melt_attribution_coupling.png)
- [q1/fig_peak/peak_swe.png](Analysis/q1/fig_peak/peak_swe.png)
- [q1/fig_swe_regime/swe_regime_summary.png](Analysis/q1/fig_swe_regime/swe_regime_summary.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/flow_timing/flow_timing.csv](Analysis/q1/flow_timing/flow_timing.csv)
- [q1/metrics/snowpack_metrics.csv](Analysis/q1/metrics/snowpack_metrics.csv)
- [q1/rain_on_snow/rain_on_snow_counts.csv](Analysis/q1/rain_on_snow/rain_on_snow_counts.csv)
- [q1/rain_on_snow/rain_on_snow_days.csv](Analysis/q1/rain_on_snow/rain_on_snow_days.csv)
- [q1/snowfall_frac/snowfall_fraction.csv](Analysis/q1/snowfall_frac/snowfall_fraction.csv)
- [q1/snow_drought/snow_drought.csv](Analysis/q1/snow_drought/snow_drought.csv)
- [q1/snow_flow_lag/snowpack_flow_lag.csv](Analysis/q1/snow_flow_lag/snowpack_flow_lag.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.basin.timeseries
- fetch.snow.station
- fetch.snow.station
- fetch.snow.station
- fetch.streamflow.daily
- fetch.streamflow.daily
- fetch.streamflow.daily

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
