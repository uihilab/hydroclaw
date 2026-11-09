# Q1: How far and how deep did the flood spread over the Beaverdam Creek valley during 16 May 2014, 06:00–22:00 UTC?

Places: 01643880, beaverdam_valley. Period: 2014-05-16 to 2014-05-16. Units: US customary.

## Data

- `Data/geo-dem_usgs-3dep-dem_98eef2` (fetch.geo.dem), read by step fetch_usgs_3dep_dem
- `Data/waterquality-continuous_01643880_2014-05-16t06-00-00z_2014-05-16t22-00-00z_c7121a` (fetch.waterquality.continuous), read by step fetch_inflow

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| fetch_usgs_3dep_dem | USGS 3D Elevation Program seamless DEM (1/3 arc-second, about 10 m; 1 m where lidar exists) (USGS) | — | `Data/geo-dem_usgs-3dep-dem_98eef2` |
| inundation_simulation | Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall | data geo-dem_usgs-3dep-dem_98eef2, check_inflow | `Analysis/q1/inundation_simulation` |
| fig_inundation_simulation | Map of sites, polygons or a gridded field of dynamic 2-d flood inundation (shallow-water equations) on a dem, forced by an observed hydrograph and/or rainfall | inundation_simulation, roughness_low, roughness_high | `Analysis/q1/fig_inundation_simulation` |
| fetch_inflow | USGS continuous (instantaneous) or daily water-quality sensor values | — | `Data/waterquality-continuous_01643880_2014-05-16t06-00-00z_2014-05-16t22-00-00z_c7121a` |
| check_inflow | Record length, missing fraction and gaps | data waterquality-continuous_01643880_2014-05-16t06-00-00z_2014-05-16t22-00-00z_c7121a | `Analysis/q1/check_inflow` |
| inflow_hydrograph | Time-series figure | check_inflow | `Analysis/q1/inflow_hydrograph` |
| roughness_low | Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall | data geo-dem_usgs-3dep-dem_98eef2, check_inflow | `Analysis/q1/roughness_low` |
| roughness_high | Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall | data geo-dem_usgs-3dep-dem_98eef2, check_inflow | `Analysis/q1/roughness_high` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data geo-dem_usgs-3dep-dem_98eef2, data waterquality-continuous_01643880_2014-05-16t06-00-00z_2014-05-16t22-00-00z_c7121a | `Analysis/q1/data_overview` |
