---
name: geo.terrain.twi
description: Topographic wetness index (Geospatial).
---

# Topographic wetness index

`geo.terrain.twi` · Geospatial · Terrain attributes (HAND, slope, curvature, wetness index). Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[flow_accumulation]`
- In `slope`: `grid<static,grid>[slope]`
- Out `path`: `grid<static,grid>[twi]`

## Methods

### Topographic wetness index ln(a / tan beta) (`geo.twi.beven_kirkby`)
Convert flow accumulation to specific contributing area a (upslope area per unit contour width) and compute ln(a / tan beta) with local slope beta, setting a minimum slope to avoid division by zero; multiple-flow-direction accumulation is recommended.
- References: BevenKirkby1979 (Beven, K. J., & Kirkby, M. J. (1979). A physically based, variable contributing area model of basin hydrology. Hydrological Sciences Bulletin, 24(1), 43-69.); Sorensen2006 (Sorensen, R., Zinko, U., & Seibert, J. (2006). On the calculation of the topographic wetness index: evaluation of different methods based on field observations. Hydrology and Earth System Sciences, 10(1), 101-112.)
- Implementations: `python:whitebox.WhiteboxTools.wetness_index`, `r:whitebox::wbt_wetness_index`
- Validation sources: published: Sorensen et al. (2006) comparison of TWI formulations against field observations
- Runs: package call `whitebox.WhiteboxTools`, tested: 2026-11-08, generic caller through the runner: FD8 accumulation and whitebox slope of the 3DEP DEM

## Where its data come from and go
- Fed by: `geo.flow.accumulation` (Flow accumulation (upslope cells or specific contributing area)), `geo.terrain.slope` (Slope and aspect from a DEM)
- Shared transforms that can prepare its input: `transform.climatology`, `transform.anomaly`, `transform.standardize`, `transform.detrend`, `transform.regrid`
- Also accepted by 32 analyses that take any series.
