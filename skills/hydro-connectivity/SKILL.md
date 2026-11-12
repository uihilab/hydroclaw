---
name: hydro-connectivity
description: Connectivity: which capability answers which question, by family, with the points that span a family. Each capability's own procedure comes from describe_capability.
domain: glue
---

# Connectivity

<!-- generated: domain procedure -->
Generated from the method graph (`compute/graph`) by `scripts/refresh-procedures.mjs`; do not edit by hand. Methods and when to use each, checks, reporting and pitfalls are in each capability's procedure: `hydro describe_capability` with its id.

## Tools

### Temporal aggregation, windows and alignment
- `transform.resample`: Temporal aggregation (sum, mean, min, max, median) to a coarser step
- `transform.rolling`: Moving-window statistic
- `transform.align`: Align and merge two series on their common dates
- `transform.difference`: Residual: observed minus predicted

### Extreme-value sampling (block maxima and minima, peaks over threshold)
- `transform.block_maxima`: Block maxima (annual, water-year, seasonal or monthly)
- `transform.block_minima`: Block minima of an n-day moving mean (low-flow series)
- `transform.peaks_over_threshold`: Peaks over threshold with declustering

### Climatologies, anomalies, standardization, detrending, deseasonalizing
- `transform.climatology`: Climatology per calendar period over a base period
- `transform.anomaly`: Anomalies from a climatology (fixed or sliding base period)
- `transform.standardize`: Standardize to z-scores (by calendar period or whole record)
- `transform.detrend`: Remove a fitted trend (linear, polynomial or LOESS)
- `transform.deseasonalize`: Remove the seasonal cycle (mean cycle, harmonic fit or STL)

### Grid to point, grid to area, regridding, zonal statistics
- Every grid and polygon carries an explicit CRS; areas are computed in a projected, equal-area CRS (metres), not in degrees.
- The bbox or polygon lies inside the coverage of each product it is applied to (the dataset's `coverage`).
- Resample categorical rasters (land cover, masks) with nearest neighbour only.

- `transform.domain_mean`: Area-weighted mean of a grid over a domain (polygon, bbox or whole grid)
- `transform.point_extract`: Values of a grid at points (nearest cell or bilinear)
- `transform.regrid`: Regrid to a target grid (bilinear, conservative, nearest)
- `geo.zonal_stats`: Zonal statistics of a raster over polygons

### Completeness, ranges, gap filling
- `qaqc.completeness`: Record length, missing fraction and gaps
- `qaqc.range`: Range, spike and flat-line checks with flags
- `qaqc.gap_fill`: Fill short gaps (interpolation, regression on a neighbour, or climatology)

### Tests of method assumptions: trend, change point, autocorrelation, normality, goodness of fit
- `trend.monotonic`: Monotonic trend test and slope
- `trend.linear_ar`: Linear trend with autocorrelated (AR) errors and its confidence interval
- `changepoint.single`: Single change-point (homogeneity) test
- `changepoint.multiple`: Multiple change points (segmentation)
- `stats.autocorrelation`: Autocorrelation function and Ljung-Box test
- `stats.normality`: Normality test
- `stats.goodness_of_fit`: Goodness of fit of a fitted distribution to its sample

### Standard figures
- The reference dataset is drawn in `ROLE_COLORS['reference']` and the evaluated dataset in `ROLE_COLORS['evaluated']`.

- `figure.timeseries`: Time-series figure
- `figure.frequency`: Frequency curve with confidence limits and plotted sample
- `figure.animation`: Animation of a gridded field over time (flood depth, snow cover, vegetation or water index, land cover across years)
- `figure.map`: Map of sites, polygons or a gridded field
- `figure.comparison`: Scatter or 1:1 comparison of two estimates with metrics
- `figure.multipanel`: Multi-panel figure comparing places on shared axes

### The study scope (sites, area) as typed geometry
- `scope.geometry`: Study sites and area from the confirmed scope (set_scope) as geometry
