# Example: Rating-curve shifts of the Guadalupe River at Hunt, Texas

| | |
|---|---|
| Study area | Guadalupe River at Hunt, TX |
| Site | 08165500 |
| Coordinates | 30.0622, -99.3214 |
| Period | 1991-10-01 to 2024-09-30 |
| Recipe | rating-curve-shifts |

## Questions

- **q1**: What is the stage-discharge relation at this gage, and did it shift after large floods?

## Last run

Pipeline `swarm-1794517002222-3ef3bb`, started 2026-11-12 20:56 UTC: complete. 8 of 8 steps complete.

| Step | Skill | Status |
|---|---|---|
| measurements | hydro-run-python | complete |
| fit | hydro-run-python | complete |
| residuals | hydro-run-r | complete |
| shifts | hydro-run-r | complete |
| peaks | hydro-fetch-usgs | complete |
| fig_residuals | hydro-plot-timeseries | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| measurements | site USGS-08165500; rows 227; paired_with_gage_height 227; start 1991-10-08T21:00:00Z; end 2024-09-05T17:26:34Z; time_zone UTC |
| fit | form Q = a (h - h0)^b; a 234.9; b 1.826; h0 7.447; se_ln_a 0.03301; se_b 0.09535; se_h0 0.01765; h0_fixed false |
| residuals | rows 227; extrapolated 0; below_h0 0; median_residual_pct 1.114; mean_abs_residual_pct 14.49 |
| shifts | rows 3; ignored_params model |
| peaks | site USGS-08165500; parameter_code 00060 |
| fig_residuals | series_plotted 1 |
| study_map | (files only) |
| data_overview | n_datasets 2; min_completeness_pct 100 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/fig_residuals/rating_residuals.png](Analysis/q1/fig_residuals/rating_residuals.png)
- [q1/fit/rating_curve.png](Analysis/q1/fit/rating_curve.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/fit/rating_fit.csv](Analysis/q1/fit/rating_fit.csv)
- [q1/residuals/rated_discharge.csv](Analysis/q1/residuals/rated_discharge.csv)
- [q1/shifts/change_point_index.csv](Analysis/q1/shifts/change_point_index.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.streamflow.measurements
- fetch.streamflow.peaks

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
