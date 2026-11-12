---
name: fetch.hydrogeology
description: Hydrogeologic maps: principal aquifers and global permeability and porosity (GLHYMPS) (Land hydrology).
---

# Hydrogeologic maps: principal aquifers and global permeability and porosity (GLHYMPS)

`fetch.hydrogeology` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `geometry<static,region>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `layer` | string (principal_aquifers, glhymps) |  |  |
| `bbox` | number[] |  |  |

## Methods

### USGS principal aquifers of the United States (`fetch.principal_aquifers`)
Read the principal-aquifer polygons and clip them to the box.
- References: USGS_PrincipalAquifers (U.S. Geological Survey. (2003). Principal aquifers of the 48 conterminous United States, Hawaii, Puerto Rico, and the U.S. Virgin Islands [Data set].)
- Implementations: `python:geopandas.read_file`
- Runs: library script `python/fetch.principal_aquifers.py`, tested: bbox [-104.8,39.6,-104.6,39.8] (east Denver): Denver Basin aquifer system, 1 polygon, 6 s; Front Range bbox returns Other rocks, run 2026-11-08

### GLHYMPS 2.0 global permeability and porosity (`fetch.glhymps`)
Read the GLHYMPS 2.0 polygons (logarithmic permeability of the unconsolidated and consolidated layers, porosity) and clip them to the box.
- References: Huscroft2018 (Huscroft, J., Gleeson, T., Hartmann, J., & Börker, J. (2018). Compiling and mapping global permeability of the unconsolidated and consolidated Earth: GLobal HYdrogeology MaPS 2.0 (GLHYMPS 2.0). Geophysical Research Letters, 45(4), 1897–1904.)
- Implementations: `python:geopandas.read_file`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### Principal aquifers of the United States (`usgs-principal-aquifers`)
U.S. Geological Survey. conterminous U.S., Alaska, Hawaii, Puerto Rico, U.S. Virgin Islands, static, 1:5,000,000 polygons. Cite USGS_PrincipalAquifers.

### GLHYMPS 2.0 global hydrogeology (permeability and porosity) (`glhymps-2`)
Huscroft, Gleeson, Hartmann and Borker. global, static, polygons of the unconsolidated and consolidated layers. Cite Huscroft2018.

## Where its data come from and go
- Feeds: `groundwater.storage_change` (Groundwater storage change from mapped head change and storage coefficient), `geo.basin.hypsometry` (Hypsometric curve and integral of areas), `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `geo.landcover.summary` (Land-cover class fractions within polygons), `geo.landcover.change` (Land-cover transition matrix between two dates), `geo.reproject.vector` (Reproject vector geometries to another coordinate reference system), `geo.raster.mosaic_clip` (Mosaic raster tiles and clip to a polygon), `transform.domain_mean` (Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)), `geo.zonal_stats` (Zonal statistics of a raster over polygons)
- Also accepted by 20 analyses that take any series.
