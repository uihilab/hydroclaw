# Example: April–July water-supply forecast for the Michigan River near Cameron Pass, Colorado

| | |
|---|---|
| Study area | Michigan River near Cameron Pass, CO |
| Site | 06614800 |
| Stations | 551:CO:SNTL, 565:CO:SNTL |
| Coordinates | 40.4961, -105.8644 |
| Period | 1990-10-01 to 2024-09-30 |
| Recipe | water-supply-forecast |

## Questions

- **q1**: How much water will this river deliver between April and July, given the snowpack and precipitation on 1 April, and how skilful is that forecast in past years?

## Last run

Pipeline `swarm-1794517400816-64dc0f`, started 2026-11-12 21:03 UTC: complete. 8 of 8 steps complete.

| Step | Skill | Status |
|---|---|---|
| snow1 | hydro-run-r | complete |
| snow2 | hydro-run-r | complete |
| flow | hydro-fetch-usgs | complete |
| forecast | hydro-run-r | complete |
| trend_volume | hydro-mann-kendall | complete |
| fig_hindcast | hydro-plot-timeseries | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| snow1 | station 551:CO:SNTL; site_name joe wright; rows 12419; start 1990-10-01; end 2024-09-30; missing_days 0; elevation_m 3091; elements WTEQ–PREC |
| snow2 | station 565:CO:SNTL; site_name lake irene; rows 12419; start 1990-10-01; end 2024-09-30; missing_days 0; elevation_m 3255; elements WTEQ–PREC |
| flow | site USGS-06614800; parameter_code 00060 |
| forecast | years_fitted 34; ncomp 1; jackknife_se_m3 419981; loo_nse 0.39; mean_volume_m3 2157211 |
| trend_volume | variable observed_volume_m3; n_records 34; period 1991-07-31–2024-07-31; mann_kendall.tau -0.0018; mann_kendall.p_value 1; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 1 |
| fig_hindcast | series_plotted 2 |
| study_map | (files only) |
| data_overview | n_datasets 3; min_completeness_pct 100 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/fig_hindcast/wsf_hindcast.png](Analysis/q1/fig_hindcast/wsf_hindcast.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/forecast/water_supply_forecast.csv](Analysis/q1/forecast/water_supply_forecast.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.snow.station
- fetch.snow.station
- fetch.streamflow.daily

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
