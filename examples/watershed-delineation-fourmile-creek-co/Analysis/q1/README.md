# Q1: What is the watershed upstream of this outlet, what stream network does the DEM give, and what are its morphometric parameters?

Places: 06727500. Period: 1991-10-01 to 2024-09-30. Units: US customary.

## Data

- `Data/geo-dem_e411b4` (fetch.geo.dem), read by step dem
- `Data/geo-hydrography_bae8cc` (fetch.geo.hydrography), read by step nhd

## Steps

| Step | What | Reads | Writes |
|---|---|---|---|
| dem | USGS 3DEP 30 m DEM over the region (draw the region so it contains the whole basin) | — | `Data/geo-dem_e411b4` |
| filled | Depression filling (priority flood) with flat resolution | data geo-dem_e411b4 | `Analysis/q1/filled` |
| fdir | D8 flow direction | filled | `Analysis/q1/fdir` |
| facc | Flow accumulation (contributing cells) | filled, fdir | `Analysis/q1/facc` |
| streams | Stream network from a 1 km² contributing-area threshold (raster and lines) | facc, fdir | `Analysis/q1/streams` |
| basin | D8 watershed upstream of the study point (outlet snapped to the nearest extracted stream cell within 300 m) | fdir, streams | `Analysis/q1/basin` |
| hypsometry | Hypsometric curve and integral of the basin | filled, basin | `Analysis/q1/hypsometry` |
| morphometry | Morphometric parameters: area, perimeter, basin length, relief ratio, form, circularity and elongation ratios, Strahler orders, drainage density, stream frequency, bifurcation and length ratios | basin, streams, fdir, filled | `Analysis/q1/morphometry` |
| nhd | NHDPlus HR flowlines over the region, to check the extracted network | — | `Data/geo-hydrography_bae8cc` |
| fig_basin | Map of the basin boundary and stream network over the DEM | basin, streams | `Analysis/q1/fig_basin` |
| study_map | Map of the study area: gauges, stations and basins, with a locator | — | `Analysis/q1/study_map` |
| data_overview | Record length, coverage and gaps of every dataset | data geo-dem_e411b4, data geo-hydrography_bae8cc | `Analysis/q1/data_overview` |
