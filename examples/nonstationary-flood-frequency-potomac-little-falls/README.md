# Example: Non-stationary flood frequency of the Potomac River at Little Falls

| | |
|---|---|
| Study area | Potomac River near Washington, DC (Little Falls) |
| Site | 01646500 |
| Coordinates | 38.9497, -77.1275 |
| Period | 1940-10-01 to 2024-09-30 |
| Recipe | nonstationary-flood-frequency |

## Questions

- **q1**: Are annual flood peaks at this gage non-stationary in time or with temperature, and how do time-varying design floods differ from the stationary Bulletin 17C estimates?

## Last run

Pipeline `swarm-1794540478852-af1689`, started 2026-11-13 03:27 UTC: complete. 12 of 12 steps complete.

| Step | Skill | Status |
|---|---|---|
| peaks | hydro-fetch-usgs | complete |
| climate | hydro-open-meteo-fetch | complete |
| temp_annual | hydro-resample | complete |
| stationary | hydro-flood-frequency | complete |
| trend | hydro-mann-kendall | complete |
| ns_time | hydro-run-r | complete |
| ns_temp | hydro-run-r | complete |
| magnification | hydro-run-python | complete |
| fig_curve | hydro-plot-frequency | complete |
| fig_levels | hydro-plot-timeseries | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| peaks | site USGS-01646500; parameter_code 00060 |
| climate | start 1940-10-01; end 2024-09-30; record_days 30681; variables temp_c; total_precip_mm 0; model ERA5 reanalysis (archive) |
| temp_annual | input_rows 30681; target_freq annual; aggregation mean; min_coverage 0.9; incomplete_periods_blanked 2; value_cols temp_c |
| stationary | series_type annual_peaks; n_years 84; water_years 1941–2024; confidence_level 0.9; confidence_pct 90; q100_cfs 364800 |
| trend | variable flow_cfs; n_records 84; period 1941-04-07–2024-04-05; mann_kendall.tau 0.0427; mann_kendall.p_value 0.5675; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.2925 |
| ns_time | n 84; covariate water years since the first year; location_fun ~year; deviance 0.1453; p_value 0.7031; aic_stationary 2072; aic_nonstationary 2074; preferred stationary |
| ns_temp | n 83; covariate temp_c; location_fun ~covariate; deviance 0.2504; p_value 0.6168; aic_stationary 2049; aic_nonstationary 2051; preferred stationary |
| magnification | n 84; trend_ln_per_year 0.0002687; trend_se 0.00215; trend_p_value 0.9008; residual_sd_ln 0.4777; decade_step 10; reference_year 2024; design_life 50 |
| fig_curve | points 84 |
| fig_levels | series_plotted 3 |
| study_map | (files only) |
| data_overview | n_datasets 2; min_completeness_pct 100 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/fig_curve/flood_frequency_curve.png](Analysis/q1/fig_curve/flood_frequency_curve.png)
- [q1/fig_levels/nonstationary_return_levels.png](Analysis/q1/fig_levels/nonstationary_return_levels.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/magnification/flood_magnification.csv](Analysis/q1/magnification/flood_magnification.csv)
- [q1/ns_temp/nonstationary_return_levels.csv](Analysis/q1/ns_temp/nonstationary_return_levels.csv)
- [q1/ns_temp/return_levels_at_covariate.csv](Analysis/q1/ns_temp/return_levels_at_covariate.csv)
- [q1/ns_time/nonstationary_return_levels.csv](Analysis/q1/ns_time/nonstationary_return_levels.csv)
- [q1/ns_time/return_levels_at_covariate.csv](Analysis/q1/ns_time/return_levels_at_covariate.csv)
- [q1/stationary/usgs_01646500_peaks_ams.csv](Analysis/q1/stationary/usgs_01646500_peaks_ams.csv)
- [q1/stationary/usgs_01646500_peaks_flood_frequency.csv](Analysis/q1/stationary/usgs_01646500_peaks_flood_frequency.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)
- [q1/temp_annual/open_meteo_38.9497_-77.1275_annual.csv](Analysis/q1/temp_annual/open_meteo_38.9497_-77.1275_annual.csv)

## Data requests

- fetch.climate.daily
- fetch.streamflow.peaks

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
