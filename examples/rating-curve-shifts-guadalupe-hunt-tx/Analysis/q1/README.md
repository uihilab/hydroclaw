# Q1: What is the stage-discharge relation at this gage, and did it shift after large floods?

Places: 08165500. Period: 1991-10-01 to 2024-09-30. Units: US customary.

## Data

- `Data/streamflow-measurements_08165500_1991-10-01_2024-09-30` (fetch.streamflow.measurements), read by step measurements
- `Data/streamflow-peaks_08165500_peaks_1991-10-01_2024-09-30` (fetch.streamflow.peaks), read by step peaks

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| measurements | USGS field measurements of gage height and discharge; write CSV (date, stage_ft, discharge_cfs) | — | `Data/streamflow-measurements_08165500_1991-10-01_2024-09-30` |
| fit | Power-law rating Q = a (h - h0)^b fitted to the measurements, with its interval; also plot the curve with the measurements | data streamflow-measurements_08165500_1991-10-01_2024-09-30 | `Analysis/q1/fit` |
| residuals | Discharge predicted by the curve at each measured stage; write CSV (date, measured_cfs, rated_cfs, residual_pct) | data streamflow-measurements_08165500_1991-10-01_2024-09-30, fit | `Analysis/q1/residuals` |
| shifts | Shifts: change points in the measurement residuals (residual_pct) over time | residuals | `Analysis/q1/shifts` |
| peaks | Annual peaks, to relate the shifts to floods | — | `Data/streamflow-peaks_08165500_peaks_1991-10-01_2024-09-30` |
| fig_residuals | Measurement residuals from the rating over time | residuals | `Analysis/q1/fig_residuals` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data streamflow-measurements_08165500_1991-10-01_2024-09-30, data streamflow-peaks_08165500_peaks_1991-10-01_2024-09-30 | `Analysis/q1/data_overview` |
