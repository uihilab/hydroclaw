# Fetch methods without a library script

`index.fetch.json` lists 39 fetch methods (58 entries; a method may have variants by input),
each run once against its live source on 2026-11-08. These implementations have no tested script.

## Script written, not registered (needs credentials or a local dataset)

| Method | Why | To register it |
|---|---|---|
| `fetch.gridded_subset@python:pydaymet` | Daymet's ORNL DAAC server now requires an Earthdata login (HTTP 401) | Earthdata login in `~/.netrc`, then a live run |
| `fetch.gridded_subset@python:cdsapi` (era5-monthly) | No CDS account on the test machine (`~/.cdsapirc`) | CDS key, then a live run |
| `fetch.earthaccess@python:earthaccess`, `geo.fetch.earthaccess@python:earthaccess` | Earthdata login required (`~/.netrc` or `EARTHDATA_USERNAME`/`PASSWORD`) | Same |
| `fetch.copernicus_marine.toolbox@python:copernicusmarine` | Copernicus Marine login required | `copernicusmarine login`, then a live run |
| `wq.fetch.attains@r:rATTAINS` | ATTAINS now returns 403 without an api.data.gov key | Key in `RATTAINS_TOKEN`; the flattening of a real response is unverified |
| `fetch.camels_attributes@python:neuralhydrology`, `fetch.camels_forcing@python:neuralhydrology` | neuralhydrology only reads a local CAMELS-US directory | Download CAMELS-US once; pass `data_dir` |

Each of these scripts passes scriptGuard and fails with the reason when the credential or directory is missing.

## Package broken against the current service

| Method | Failure |
|---|---|
| `fetch.coops.api@r:VulnToolkit` | `noaa.parameters()` parses a NOAA station page that now returns 0 rows; `noaa()` errors. No predictions product. Use `@python:noaa-coops` or `@python:searvey`. |
| `fetch.psmsl.rlr@r:VulnToolkit` | `psmsl()` station lookup returns the wrong row count ("replacement has 68 rows, data has 2622"). Use `@python:pandas`. |

## No script

| Method | Why |
|---|---|
| `fetch.glhymps@python:geopandas` | GLHYMPS 2.0 (Borealis, doi:10.5683/SP2/TTJNIU) is one 2.6 GB zipped shapefile with no subsetting service; it needs a one-time local copy and a file input. |
| `fetch.ameriflux` (`fetch.flux.tower`) | The graph lists no implementation; AmeriFlux downloads need the user's account. |
| `fetch.sparrow` | Capability without a method in the graph. |

## Partial coverage in registered scripts

- `fetch.ndbc.files@python:searvey`: stdmet returns an empty table (searvey's NDBC parser under pandas 2.3); the script fails with that message. `@python:mhkit` serves stdmet.
- `geo.fetch.stac_odc@python:stackstac`: MODIS has no EPSG code, so it needs `crs` (e.g. EPSG:5070); without it the script fails. `@python:odc-stac` reads the native grid.
- `geo.fetch.3dep@r:elevatr` reads AWS Terrain Tiles (3DEP-derived in the US), not the 3DEP service.
- `geo.fetch.nhd_wbd@r:nhdplusTools` flowline/catchment/waterbody downloads the HU4 NHDPlus HR geodatabase (hundreds of MB) on the first run in a project.
- R raster outputs (`prism`, `rsi`) are multi-band GeoTIFFs: `ncdf4` is not in `compute/.Rlib`.
- `fetch.index_tables@r:rsoi` has no pna or amo; `@python:pandas` covers all eight indices.

## Out of scope (a core skill covers the capability)

fetch.climate.daily (hydro-open-meteo-fetch), fetch.forcing.gridded (hydro-fetch-aorc),
fetch.streamflow.daily / .peaks / .sites and fetch.site.metadata (hydro-fetch-usgs),
fetch.groundwater.levels / .levels.area / .sites / .grid (hydro-fetch-groundwater).
