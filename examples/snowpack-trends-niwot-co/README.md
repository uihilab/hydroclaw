# Example: Snowpack trends at Niwot SNOTEL, Colorado Front Range

| | |
|---|---|
| Study area | Niwot SNOTEL, CO |
| Stations | 663:CO:SNTL |
| Coordinates | 40.04, -105.54 |
| Period | 1991-10-01 to 2024-09-30 |
| Recipe | snowpack-trends |

## Questions

- **q1**: How have peak snow water equivalent, its date and the melt rate changed at this snow station?

## Last run

Pipeline `swarm-1794517442821-f5a7f9`, started 2026-11-12 21:04 UTC: complete. 8 of 8 steps complete.

| Step | Skill | Status |
|---|---|---|
| swe | hydro-run-r | complete |
| metrics | hydro-run-python | complete |
| trend_peak | hydro-mann-kendall | complete |
| trend_timing | hydro-mann-kendall | complete |
| trend_melt | hydro-mann-kendall | complete |
| fig_peak | hydro-plot-timeseries | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| swe | station 663:CO:SNTL; site_name niwot; rows 12054; start 1991-10-01; end 2024-09-30; missing_days 0; elevation_m 3030 |
| metrics | rows 33; years_dropped_for_coverage 0 |
| trend_peak | variable peak_swe_mm; n_records 33; period 1992-09-30–2024-09-30; mann_kendall.tau -0.0455; mann_kendall.p_value 0.7214; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.6339 |
| trend_timing | variable peak_doy; n_records 33; period 1992-09-30–2024-09-30; mann_kendall.tau -0.0625; mann_kendall.p_value 0.6196; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.6196 |
| trend_melt | variable melt_rate_mm_day; n_records 33; period 1992-09-30–2024-09-30; mann_kendall.tau -0.1439; mann_kendall.p_value 0.2452; mann_kendall.trend no_trend; mann_kendall.significant false; modified_mann_kendall.p_value 0.07687 |
| fig_peak | series_plotted 1 |
| study_map | (files only) |
| data_overview | n_datasets 1; min_completeness_pct 100 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/fig_peak/peak_swe.png](Analysis/q1/fig_peak/peak_swe.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/metrics/snowpack_metrics.csv](Analysis/q1/metrics/snowpack_metrics.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.snow.station

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
