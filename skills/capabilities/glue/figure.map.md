---
name: figure.map
description: Map of sites, polygons or a gridded field (Connectivity).
---

# Map of sites, polygons or a gridded field

`figure.map` · Connectivity · Standard figures. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<*,*>[$v]`
- Out `figure`: `figure<static,*>[]`

## Methods
Fields (climatology, totals, ET0) take a sequential scale (e.g. `viridis`, `YlGnBu` for precipitation), and anomaly, bias and trend maps a diverging scale centred on zero (`RdBu`, `BrBG` for wet/dry). SPI or SPEI classes use `DROUGHT_CLASS_COLORS`, choropleths of `geo.zonal_stats` values follow the sequential or diverging rule, and site maps (gages, stations, study area) colour markers by role (`ROLE_COLORS`).

### Map figure (`figure.map.cartopy`)
Plot sites, polygons or a gridded field on a projected map with coastlines and a colour bar.
- Implementations: `python:cartopy.crs.PlateCarree`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Checks
- Know the data CRS: lat/lon grids plot with `transform=ccrs.PlateCarree()`; projected grids need their own CRS.
- Use an equal-area projection (e.g. Albers, EPSG:5070 for CONUS) when readers compare areas.
- Convert longitudes from 0–360 to −180–180 before plotting regional maps.
- Mask fill values and ocean cells for land-only products (CHIRPS, AORC) before choosing colour limits.
- Diverging limits are symmetric (±max |value| or a fixed percentile); sequential limits come from the data range or fixed published classes.
- Outline the study area or basin from `scope.geometry`; add coastlines and borders sparingly.

## Reporting
- Caption: variable and units, statistic, dataset, period, base period for anomalies, projection, and significance test with α and correction.
- Colourbar labelled with units; panels in multi-map figures share limits when compared.

## Pitfalls
- Rainbow (`jet`) and red–green scales mislead and fail for colour-blind readers.
- Per-cell significance without a field-level correction overstates the area of significant change; apply `stats.field_significance` before stippling.
- `pcolormesh` with cell centres shifts the grid by half a cell; use cell edges or `shading="auto"`.
- Regridding for display hides the native resolution; map at native resolution unless comparing products.
- Scale bars and north arrows are wrong on global or small-scale maps; add them only for local maps in a projected CRS.
