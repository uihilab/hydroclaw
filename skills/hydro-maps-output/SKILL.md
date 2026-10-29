---
name: hydro-maps-output
description: Use when a study needs a map of sites, basins, or a gridded field (climatology, anomaly, bias, trend); covers tools, projections, colour scales, and captions.
---

# Maps

## Tools
- Capability `figure.map` (method `figure.map.cartopy`): input any grid, geometry, or table with coordinates; output a figure (PNG and PDF). No validated compute skill yet; the plan runs it as a method script through `run_method`.
- Inputs usually come from `transform.climatology`, `transform.anomaly`, `dependence.correlation_field`, `geo.zonal_stats`, `geo.basin.delineate` (see `hydro-spatial`), or per-site tables from `eval.product.continuous` and `trend.monotonic`.
- Significance stippling over many cells: `stats.field_significance` (methods `fdr.benjamini_hochberg`, `fdr.wilks2016`).
- Sequence: `plan_study` with the analysis goal, then add a `figure.map` step on its output → `run_plan`.
- In method scripts: `from hydro_style import apply_publication_style, finalize_figure, ROLE_COLORS, PALETTE` (also `DROUGHT_CLASS_COLORS`, `SEASON_COLORS`, `VAR_COLORS`). `finalize_figure` writes 300-dpi PNG and PDF to `Figures/`. Layout patterns: `scientific-figure-making`.

## Choosing a map type
| Map | When to use | Colour scale |
|---|---|---|
| Field (pcolormesh) | Climatology, totals, ET0 | Sequential (e.g. `viridis`, `YlGnBu` for precipitation) |
| Anomaly, bias, trend | Departures from a base or reference | Diverging, centred on zero (`RdBu`, `BrBG` for wet/dry) |
| Drought classes | SPI or SPEI categories | `DROUGHT_CLASS_COLORS` from `hydro_style` |
| Choropleth | Basin or zone values from `geo.zonal_stats` | Sequential or diverging as above |
| Site map | Gages, stations, study area | Markers by role (`ROLE_COLORS`) |

## Data and checks
- Know the data CRS. Lat/lon grids plot with `transform=ccrs.PlateCarree()`; projected grids need their own CRS.
- Use an equal-area projection (e.g. Albers, EPSG:5070 for CONUS) when readers compare areas.
- Convert longitudes from 0–360 to −180–180 before plotting regional maps.
- Mask fill values and ocean cells for land-only products (CHIRPS, AORC) before choosing colour limits.
- Diverging limits are symmetric (±max |value| or a fixed percentile); sequential limits come from the data range or fixed published classes.
- Outline the study area or basin from `scope.geometry`; add coastlines and borders sparingly.

## Reporting
- Caption: variable and units, statistic, dataset, period, base period for anomalies, projection, and significance test with α and correction.
- Colourbar labelled with units. Panels in multi-map figures share limits when compared.
- Methods text comes from the run record of the analysis step, not from the map.

## Pitfalls
- Rainbow (`jet`) and red–green scales mislead and fail for colour-blind readers; use the scales above.
- Per-cell significance without a field-level correction overstates the area of significant change; apply `stats.field_significance`.
- `pcolormesh` with cell centres shifts the grid by half a cell; use cell edges or `shading="auto"`.
- Regridding for display hides the native resolution; map at native resolution unless comparing products.
- Scale bars and north arrows are wrong on global or small-scale maps; add them only for local maps in a projected CRS.
