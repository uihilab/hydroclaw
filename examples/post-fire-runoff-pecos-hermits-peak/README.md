# Example: Runoff response of the Pecos River before and after the 2022 Hermits Peak fire

| | |
|---|---|
| Study area | Pecos River near Pecos, NM |
| Site | 08378500 |
| Coordinates | 35.7086, -105.6825 |
| Period | 2012-10-01 to 2024-09-30 |
| Recipe | post-fire-runoff |

## Questions

- **q1**: Did rainfall-runoff response at this gage change after the wildfire: event runoff coefficients and peak flows before against after the fire?

## Last run

Pipeline `swarm-1794540695863-552171`, started 2026-11-13 03:31 UTC: complete. 7 of 7 steps complete.

| Step | Skill | Status |
|---|---|---|
| flow | hydro-fetch-usgs | complete |
| qaqc | hydro-qaqc-streamflow | complete |
| climate | hydro-open-meteo-fetch | complete |
| events | hydro-run-r | complete |
| fig_events | hydro-plot-timeseries | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| flow | site USGS-08378500; parameter_code 00060 |
| qaqc | total_days 4383; negative_values_removed 0; gaps_detected 0; gaps_filled 0; outliers_flagged 0; gap_fraction 0; min_flow 9.24; max_flow 1210 |
| climate | start 2012-10-01; end 2024-09-30; record_days 4383; variables precip_mm; total_precip_mm 7077; model ERA5 reanalysis (archive) |
| events | events 75; events_with_rain 75; median_runoff_coefficient 0.08658; baseflow_index 0.6643; bf_alpha 0.925; drainage_area_km2 489.5; flow_days_interpolated 0; days 4383 |
| fig_events | series_plotted 1 |
| study_map | (files only) |
| data_overview | n_datasets 2; min_completeness_pct 100 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/fig_events/event_runoff_coefficients.png](Analysis/q1/fig_events/event_runoff_coefficients.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/events/rainfall_runoff_events.csv](Analysis/q1/events/rainfall_runoff_events.csv)
- [q1/qaqc/usgs_08378500_daily_qaqc.csv](Analysis/q1/qaqc/usgs_08378500_daily_qaqc.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.climate.daily
- fetch.streamflow.daily

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
