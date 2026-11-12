---
name: stac.search
description: STAC item search (collection, area, time, property filters) (Geospatial).
---

# STAC item search (collection, area, time, property filters)

`stac.search` · Geospatial · STAC catalogue search and loading. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `geometry<instant,region>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `catalog` | string | `"https://planetarycomputer.microsoft.com/api/stac/v1"` |  |
| `collection` | string |  |  |
| `bbox` | number[] |  |  |
| `datetime` | string |  |  |
| `query` | object |  |  |
| `max_items` | integer |  |  |

## Methods

### STAC API item search (`geo.stac.search_pystac`)
Open the STAC API, run an item search with collection, bbox, datetime and query filters, and return the matching items as a GeoJSON feature collection.
- References: STAC (STAC Contributors. (2024). SpatioTemporal Asset Catalog (STAC) specification. https://stacspec.org/)
- Implementations: `python:pystac_client.Client.search`, `r:rstac::stac_search`
- Validation sources: cross_implementation: pystac-client versus rstac item counts for the same query
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Feeds: `stac.load` (Load STAC items into an xarray datacube on a common grid)
- Also accepted by 19 analyses that take any series.
