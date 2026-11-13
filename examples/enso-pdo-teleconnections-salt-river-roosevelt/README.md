# Example: ENSO and PDO teleconnections to Salt River flow near Roosevelt, Arizona

| | |
|---|---|
| Study area | Salt River near Roosevelt, AZ |
| Site | 09498500 |
| Coordinates | 33.6195, -110.9215 |
| Period | 1980-10-01 to 2023-09-30 |
| Recipe | enso-pdo-teleconnections |

## Questions

- **q1**: Do El Niño and La Niña phases and the PDO shift streamflow and precipitation at this gage, and at what lead time?

## Last run

Pipeline `swarm-1794540718760-9cc734`, started 2026-11-13 03:31 UTC: complete. 15 of 15 steps complete.

| Step | Skill | Status |
|---|---|---|
| oni | hydro-run-python | complete |
| pdo | hydro-run-python | complete |
| flow | hydro-fetch-usgs | complete |
| climate | hydro-open-meteo-fetch | complete |
| flow_monthly | hydro-resample | complete |
| precip_monthly | hydro-resample | complete |
| flow_anomaly | hydro-run-python | complete |
| precip_anomaly | hydro-run-python | complete |
| phases | hydro-run-python | complete |
| composite | hydro-run-python | complete |
| lag_flow_oni | hydro-run-python | complete |
| lag_flow_pdo | hydro-run-python | complete |
| lag_precip_oni | hydro-run-python | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | complete |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| oni | index oni; rows 516; start 1980-10-01; end 2023-09-01; missing_months 0 |
| pdo | index pdo; rows 516; start 1980-10-01; end 2023-09-01; missing_months 0 |
| flow | site USGS-09498500; parameter_code 00060 |
| climate | start 1980-10-01; end 2023-09-30; record_days 15705; variables precip_mm; total_precip_mm 19910; model ERA5 reanalysis (archive) |
| flow_monthly | input_rows 15705; target_freq monthly; aggregation mean; min_coverage 0.9; incomplete_periods_blanked 0; value_cols flow_cfs |
| precip_monthly | input_rows 15705; target_freq monthly; aggregation sum; min_coverage 0.9; incomplete_periods_blanked 0; value_cols precip_mm |
| flow_anomaly | by month; base_period 1980-2023; rows 516; columns flow_cfs_anomaly; first_column_mean 0; first_column_std 1068 |
| precip_anomaly | by month; base_period 1980-2023; rows 516; columns precip_mm_anomaly; first_column_mean 0; first_column_std 36.54 |
| phases | index_column value; rounded_to 0.1 |
| composite | value_column flow_cfs_anomaly; lag_months 0; alpha 0.05; significant J06 el_nino: +248.7 (p=0.0478); groups 12 |
| lag_flow_oni | value_column flow_cfs_anomaly; index_column value; alpha 0.05 |
| lag_flow_pdo | value_column flow_cfs_anomaly; index_column value; alpha 0.05 |
| lag_precip_oni | value_column precip_mm_anomaly; index_column value; alpha 0.05 |
| study_map | (files only) |
| data_overview | n_datasets 4; min_completeness_pct 100 |

## Figures

- [q1/data_overview/data_coverage.png](Analysis/q1/data_overview/data_coverage.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/composite/composites.csv](Analysis/q1/composite/composites.csv)
- [q1/data_overview/datasets.csv](Analysis/q1/data_overview/datasets.csv)
- [q1/flow_anomaly/anomaly_usgs_09498500_daily_monthly.csv](Analysis/q1/flow_anomaly/anomaly_usgs_09498500_daily_monthly.csv)
- [q1/flow_monthly/usgs_09498500_daily_monthly.csv](Analysis/q1/flow_monthly/usgs_09498500_daily_monthly.csv)
- [q1/lag_flow_oni/lagged_correlation.csv](Analysis/q1/lag_flow_oni/lagged_correlation.csv)
- [q1/lag_flow_pdo/lagged_correlation.csv](Analysis/q1/lag_flow_pdo/lagged_correlation.csv)
- [q1/lag_precip_oni/lagged_correlation.csv](Analysis/q1/lag_precip_oni/lagged_correlation.csv)
- [q1/phases/episodes.csv](Analysis/q1/phases/episodes.csv)
- [q1/phases/phases.csv](Analysis/q1/phases/phases.csv)
- [q1/precip_anomaly/anomaly_open_meteo_33.6195_-110.9215_monthly.csv](Analysis/q1/precip_anomaly/anomaly_open_meteo_33.6195_-110.9215_monthly.csv)
- [q1/precip_monthly/open_meteo_33.6195_-110.9215_monthly.csv](Analysis/q1/precip_monthly/open_meteo_33.6195_-110.9215_monthly.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.climate.daily
- fetch.climate.index_table
- fetch.climate.index_table
- fetch.streamflow.daily

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
