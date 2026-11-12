---
name: stac.load
description: Load STAC items into an xarray datacube on a common grid (Geospatial).
---

# Load STAC items into an xarray datacube on a common grid

`stac.load` · Geospatial · STAC catalogue search and loading. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `geometry<instant,region>[]`
- Out `path`: `grid<instant,grid>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `assets` | string[] |  |  |
| `resolution` | number |  |  |
| `crs` | string |  |  |
| `bbox` | number[] |  |  |
| `chunks` | object |  |  |

## Methods

### Load STAC items into a datacube (`geo.stac.load_odc`)
Sign asset URLs when the catalogue requires it; read the selected assets of every item onto one grid (CRS, resolution, bounds) with lazy chunks; items on the same date are fused.
- References: STAC (STAC Contributors. (2024). SpatioTemporal Asset Catalog (STAC) specification. https://stacspec.org/); PlanetaryComputer (Microsoft Open Source, McFarland, M., Emanuele, R., Morris, D., & Augspurger, T. (2022). microsoft/PlanetaryComputer: October 2022. Zenodo.)
- Implementations: `python:odc.stac.load`, `python:stackstac.stack`, `python:planetary_computer.sign_inplace`, `r:rstac::items_sign`
- Validation sources: cross_implementation: odc-stac versus stackstac
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Shared transforms that can prepare its input: `transform.anomaly`, `transform.standardize`, `transform.detrend`
- Also accepted by 32 analyses that take any series.
