# Example: July 2025 flash flood on the upper Guadalupe River, Kerr County, Texas

| | |
|---|---|
| Study area | Flood-affected upper Guadalupe River corridor in Kerr County: South Fork near Hunt/Camp Mystic; Hunt–Ingram; Ingram–Kerrville; Kerrville–Center Point. Upstream North Fork, South Fork and Johnson Creek catchments provide hydrologic context; impact assessment is limited to the affected river corridor. |
| Site | 08165500, 08165300, 08166000, 08166140, 08166200, 08166250 |
| Coordinates | 30.0622, -99.3214 |
| Bounding box | -99.8, 29.8, -99, 30.2 |
| Period | 2025-06-03 to 2025-07-10 |
| Recipe | flash-flood-event |

## Questions

- **q1**: How extreme was this flash flood at the gage: how fast and how high did it rise, how rare was the rain that caused it against NOAA Atlas 14 and flash flood guidance, how long was the river above NWS flood categories, and what was reported?

## Last run

Pipeline `swarm-1794551608893-8856bc`, started 2026-11-13 06:33 UTC: complete. 24 of 25 steps complete, 1 failed.

| Step | Skill | Status |
|---|---|---|
| q_iv | hydro-run-python | complete |
| stage_iv | hydro-run-python | complete |
| basin | hydro-run-python | complete |
| site_info | hydro-fetch-usgs | complete |
| qpe | hydro-run-python | complete |
| qpe_basin | hydro-dataset-aggregate | complete |
| atlas14 | hydro-run-python | complete |
| ffg | hydro-run-python | complete |
| ari_basin | hydro-run-python | complete |
| ffg_basin | hydro-run-python | complete |
| p_gage | hydro-run-python | complete |
| ari_gage | hydro-run-python | complete |
| ffg_gage | hydro-run-python | complete |
| events | hydro-run-r | complete |
| categories | hydro-run-python | complete |
| stage_exceed | hydro-run-r | complete |
| reports | hydro-run-python | complete |
| reports_match | hydro-run-python | complete |
| q_daily | hydro-fetch-usgs | complete |
| flashiness | hydro-run-python | complete |
| fig_q | hydro-plot-timeseries | complete |
| fig_stage | hydro-plot-timeseries | complete |
| fig_rain | hydro-plot-timeseries | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | failed: Skill 'hydro-data-overview' failed: exited with code 1. <hydroclaw>\compute\skills\hydro-data-overview\run.py:36: UserWarning: Could not inf |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| q_iv | variable discharge; parameter_code 00060; rows 10614; sites 08165500; start 2025-06-03T00:00:00Z; end 2025-07-10T23:55:00Z; time_zone UTC; median_step_minutes 5 |
| stage_iv | variable stage; parameter_code 00065; rows 10386; sites 08165500; start 2025-06-03T00:00:00Z; end 2025-07-10T23:55:00Z; time_zone UTC; median_step_minutes 5 |
| basin | site 08165500; area_km2 744.2; usgs_drainage_area_km2 745.9; difference_pct -0.23 |
| site_info | site USGS-08165500 |
| qpe | variable precipitation; grid MRMS 0.01 degree lat/lon; frames 889; start 2025-06-03 00:00:00Z; end 2025-07-10 00:00:00Z; missing_fraction 0; maximum 102.3; time_zone UTC |
| qpe_basin | rows 889; period 2025-06-03T00:00–2025-07-10T00:00; domain basin; variables precipitation |
| atlas14 | rows 190; series pds; atlas NOAA Atlas 14 Volume 11 Version 2; project_area Texas; interval 90% confidence bounds |
| ffg | rows 5 |
| ari_basin | mode ari; durations 6; series_step_minutes 60; max_return_period 11.59; max_return_period_duration 12h; max_return_period_flag interpolated; max_ratio 0.589; max_ratio_duration 12h |
| ffg_basin | mode ffg; durations 5; series_step_minutes 60; max_ratio 0.822; max_ratio_duration 3h |
| p_gage | variable precipitation; parameter_code 00045; rows 9586; sites 08165500; start 2025-06-03T00:00:00Z; end 2025-07-10T23:55:00Z; time_zone UTC; median_step_minutes 5 |
| ari_gage | mode ari; durations 6; series_step_minutes 5; max_return_period 108; max_return_period_duration 3h; max_return_period_flag interpolated; max_ratio 1.016; max_ratio_duration 3h |
| ffg_gage | mode ffg; durations 5; series_step_minutes 5; max_ratio 1.519; max_ratio_duration 3h |
| events | events 5; sampling_minutes 5; drainage_area_km2 745.9; delta_y -0.5; rise_start_fraction 0.05; rainfall true; largest_peak 6626; largest_peak_time 2025-07-04T10:10:00Z |
| categories | lid HNTT2; usgs_site 08165500; name Guadalupe River at Hunt; retrieved 2026-11-13T06:33:38Z |
| stage_exceed | runs 6; highest_category major; max_stage_m 11.44; max_stage_time 2025-07-04T10:10:00Z; sampling_minutes 5; min_separation_steps 72 |
| reports | reports 1449; episodes 355; event_types Flash Flood; time_zone UTC (converted from CZ_TIMEZONE); reports_without_coordinates_before_bbox 0; start 2025-06-02T22:30:00Z; end 2025-07-10T22:15:00Z |
| reports_match | events 5; events_with_reports 1; reports_in_area 7; reports_in_area_matched 7; reports_in_area_unmatched 0; space_rule inside the basin polygon |
| q_daily | site USGS-08165500; parameter_code 00060 |
| flashiness | flashiness_index 0.4492; start 1941-10-17; end 2026-11-11; missing_days 5735; years 69; annual_median 0.1623; annual_min 0.0286; annual_max 1.345 |
| fig_q | series_plotted 1 |
| fig_stage | series_plotted 1 |
| fig_rain | series_plotted 1 |
| study_map | (files only) |

## Figures

- [q1/fig_q/event_discharge.png](Analysis/q1/fig_q/event_discharge.png)
- [q1/fig_rain/event_basin_rainfall.png](Analysis/q1/fig_rain/event_basin_rainfall.png)
- [q1/fig_stage/event_stage.png](Analysis/q1/fig_stage/event_stage.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/ari_basin/precipitation_ari_exceedance.csv](Analysis/q1/ari_basin/precipitation_ari_exceedance.csv)
- [q1/ari_gage/precipitation_ari_exceedance.csv](Analysis/q1/ari_gage/precipitation_ari_exceedance.csv)
- [q1/basin/basin_attributes.csv](Analysis/q1/basin/basin_attributes.csv)
- [q1/events/flood_event_metrics.csv](Analysis/q1/events/flood_event_metrics.csv)
- [q1/ffg_basin/precipitation_ffg_exceedance.csv](Analysis/q1/ffg_basin/precipitation_ffg_exceedance.csv)
- [q1/ffg_gage/precipitation_ffg_exceedance.csv](Analysis/q1/ffg_gage/precipitation_ffg_exceedance.csv)
- [q1/flashiness/flashiness_index.csv](Analysis/q1/flashiness/flashiness_index.csv)
- [q1/qpe_basin/basin_mean_precipitation.csv](Analysis/q1/qpe_basin/basin_mean_precipitation.csv)
- [q1/reports_match/events_with_reports.csv](Analysis/q1/reports_match/events_with_reports.csv)
- [q1/stage_exceed/flood_category_exceedance.csv](Analysis/q1/stage_exceed/flood_category_exceedance.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.flash_flood_guidance
- fetch.flood.thresholds
- fetch.precipitation.frequency
- fetch.radar.grids
- fetch.site.metadata
- fetch.storm_reports
- fetch.streamflow.daily
- fetch.streamflow.instantaneous
- fetch.streamflow.instantaneous
- fetch.streamflow.instantaneous

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
