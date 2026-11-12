---
name: fetch.geo.landcover
description: National Land Cover Database land cover for an area (Geospatial).
---

# National Land Cover Database land cover for an area

`fetch.geo.landcover` · Geospatial · Elevation, land cover, hydrography and imagery sources. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `path`: `grid<static,grid>[land_cover]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `bbox` | number[] |  |  |
| `geometry` | string |  |  |
| `year` | integer | `2021` |  |
| `resolution` | number | `30` |  |

## Methods

### NLCD via MRLC web services (`geo.fetch.nlcd`)
Request the NLCD land-cover raster for the area and year from the MRLC services and keep the class codes.
- References: Chegini2021 (Chegini, T., Li, H.-Y., & Leung, L. R. (2021). HyRiver: Hydroclimate data retriever. Journal of Open Source Software, 6(66), 3175.); Homer2020 (Homer, C., Dewitz, J., Jin, S., Xian, G., Costello, C., Danielson, P., Gass, L., Funk, M., Wickham, J., Stehman, S., Auch, R., & Riitters, K. (2020). Conterminous United States land cover change patterns 2001-2016 from the 2016 National Land Cover Database. ISPRS Journal of Photogrammetry and Remote Sensing, 162, 184-199.)
- Implementations: `python:pygeohydro.nlcd_bygeom`, `r:FedData::get_nlcd`
- Runs: library script `python/geo.fetch.nlcd.py`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), cover 2021 30 m: 70130 cells, 13 classes (42 evergreen forest dominant), 9 s, run 2026-11-08; library script `python/geo.fetch.nlcd.py`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO) (comma string), impervious 2021: 29800 cells, mean 0.59 %, max 80 %, 9 s, run 2026-11-08; library script `r/geo.fetch.nlcd.R`, tested: Fourmile Creek basin above USGS 06727500, Boulder Co. CO (63 km2, NLDI basin GeoJSON), cover 2021 30 m EPSG:5070: 70994 cells, same 13 classes as pygeohydro, 8 s, run 2026-11-08; library script `r/geo.fetch.nlcd.R`, tested: bbox [-105.45,40.02,-105.38,40.06] (Fourmile/Boulder Creek, CO), impervious 2021: 29863 cells, mean 0.60 %, max 80 %, 5 s, run 2026-11-08

## Datasets

### National Land Cover Database land cover (`nlcd-landcover`)
USGS / Multi-Resolution Land Characteristics Consortium. Conterminous United States, 2001-2021 epochs, 30 m. Cite Homer2020.

## Where its data come from and go
- Feeds: `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.landcover.change` (Land-cover transition matrix between two dates)
- Also accepted by 32 analyses that take any series.
