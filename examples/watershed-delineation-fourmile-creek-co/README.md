# Example: Watershed delineation and morphometry of Fourmile Creek at Orodell, Colorado

| | |
|---|---|
| Study area | Fourmile Creek at Orodell, CO |
| Site | 06727500 |
| Coordinates | 40.0186, -105.3261 |
| Bounding box | -105.5, 39.95, -105.25, 40.1 |
| Period | 1991-10-01 to 2024-09-30 |
| Recipe | watershed-delineation |

## Questions

- **q1**: What is the watershed upstream of this outlet, what stream network does the DEM give, and what are its morphometric parameters?

## Last run

Pipeline `swarm-1794540319809-b4461d`, started 2026-11-13 03:25 UTC: complete. 11 of 12 steps complete, 1 failed.

| Step | Skill | Status |
|---|---|---|
| dem | hydro-run-python | complete |
| filled | hydro-run-python | complete |
| fdir | hydro-run-python | complete |
| facc | hydro-run-python | complete |
| streams | hydro-run-python | complete |
| basin | hydro-run-python | complete |
| hypsometry | hydro-run-python | complete |
| morphometry | hydro-run-python | complete |
| nhd | hydro-run-python | complete |
| fig_basin | hydro-run-python | complete |
| study_map | hydro-map-study-area | complete |
| data_overview | hydro-data-overview | failed: Skill 'hydro-data-overview' failed: No datasets with data files under Data/ yet; run the questions that fetch them first.  |

## Results

What each step reported, from `.hydroclaw/pipelines/`:

| Step | Reported |
|---|---|
| dem | rows 394942; shape 627–757; resolution_m 30; crs EPSG:5070; min_m 1591; max_m 2846 |
| filled | (files only) |
| fdir | (files only) |
| facc | ignored_params fdir |
| streams | ignored_params fdir |
| basin | area_km2 53.58; cells 59538; snapped_outlet -105.3–40.02; snap_moved_m 20.9 |
| hypsometry | zones 1; cells 59538; min_m 1756; max_m 2804; mean_m 2342; hypsometric_integral 0.5593; integral_area_under_curve 0.5593 |
| morphometry | area_km2 53.58; perimeter_km 55.38; basin_length_km 15.59; relief_m 1048; relief_ratio 0.0672; form_factor 0.2205; circularity_ratio 0.2196; elongation_ratio 0.5299 |
| nhd | rows 2070; layer flowline; crs EPSG:4326; geometry_type LineString |
| fig_basin | figure Analysis\q1\fig_basin\map_watershed.png; panels 1 |
| study_map | (files only) |

## Figures

- [q1/fig_basin/map_watershed.png](Analysis/q1/fig_basin/map_watershed.png)
- [q1/study_map/study_map.png](Analysis/q1/study_map/study_map.png)

## Tables

- [q1/hypsometry/hypsometric_curve.csv](Analysis/q1/hypsometry/hypsometric_curve.csv)
- [q1/hypsometry/hypsometric_integral.csv](Analysis/q1/hypsometry/hypsometric_integral.csv)
- [q1/morphometry/morphometry.csv](Analysis/q1/morphometry/morphometry.csv)
- [q1/morphometry/stream_orders.csv](Analysis/q1/morphometry/stream_orders.csv)
- [q1/study_map/places.csv](Analysis/q1/study_map/places.csv)

## Data requests

- fetch.geo.dem
- fetch.geo.hydrography

## What the folder holds

- `Analysis/<question>/`: one folder per step with its tables (CSV) and figures (PNG).
- `.hydroclaw/questions/`: the plan of each question; `.hydroclaw/runs/`: the provenance record of every run (skill, method, parameters, input fingerprints, outputs); `.hydroclaw/pipelines/`: each pipeline run; `.hydroclaw/scripts/`: scripts the plans used.
- `Data/<request>/dataset.json`: each data request (source, station, product, period) and the version retrieved.

## Running it

The downloaded data are not included; each `Data/*/dataset.json` records its request, so the data are retrieved again when the plans run. In HydroClaw, add this folder with **Existing Workspace** on the Studies page, then run the plan from the study page. No request to an agent is needed.

Local paths in these files were replaced: `.` is the study folder, `<hydroclaw>` the HydroClaw checkout, and `~` the home folder.
