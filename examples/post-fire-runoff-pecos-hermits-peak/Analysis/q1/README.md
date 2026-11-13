# Q1: Did rainfall-runoff response at this gage change after the wildfire: event runoff coefficients and peak flows before against after the fire?

Places: 08378500. Period: 2012-10-01 to 2024-09-30. Units: US customary.

## Data

- `Data/streamflow-daily_08378500_daily_2012-10-01_2024-09-30` (fetch.streamflow.daily), read by step flow
- `Data/climate-daily_precipitation-sum_2012-10-01_2024-09-30_407ddf` (fetch.climate.daily), read by step climate

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| flow | Daily mean discharge and gage drainage area | — | `Data/streamflow-daily_08378500_daily_2012-10-01_2024-09-30` |
| qaqc | Screen negative values, gaps and outliers; fill gaps up to 7 days | data streamflow-daily_08378500_daily_2012-10-01_2024-09-30 | `Analysis/q1/qaqc` |
| climate | Daily precipitation at the gage | — | `Data/climate-daily_precipitation-sum_2012-10-01_2024-09-30_407ddf` |
| events | Rainfall-runoff events with quickflow volume, peak and runoff coefficient; write CSV (date, rain_mm, quickflow_mm, peak_cfs, runoff_coefficient) | data climate-daily_precipitation-sum_2012-10-01_2024-09-30_407ddf, data streamflow-daily_08378500_daily_2012-10-01_2024-09-30, qaqc | `Analysis/q1/events` |
| before_after | Runoff coefficients of events before and after the fire (Mann-Whitney U, two-sided) | fig_events | `Analysis/q1/before_after` |
| before_after_peaks | Event peak discharge before and after the fire (Mann-Whitney U, two-sided) | fig_events | `Analysis/q1/before_after_peaks` |
| fig_events | Multi-panel figure comparing places on shared axes | data climate-daily_precipitation-sum_2012-10-01_2024-09-30_407ddf, events, qaqc | `Analysis/q1/fig_events` |
| coverage_fig | Multi-panel figure comparing places on shared axes | data climate-daily_precipitation-sum_2012-10-01_2024-09-30_407ddf, qaqc | `Analysis/q1/coverage_fig` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
