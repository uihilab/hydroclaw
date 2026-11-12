---
name: flood.inundation.simulation
description: Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall (Land hydrology).
---

# Dynamic 2-D flood inundation (shallow-water equations) on a DEM, forced by an observed hydrograph and/or rainfall

`flood.inundation.simulation` · Land hydrology · Flood frequency: at-site, low outliers, regional, regression, non-stationary. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `path`: `grid<static,grid>[elevation]`
- In `file`: `series<instant,$s>[discharge] (optional)`
- Out `path`: `grid<static,grid>[water_depth]:simulated`
- Out `file`: `series<instant,grid>[water_depth]:simulated`
- Out `depth_frames`: `grid<subdaily,grid>[water_depth]:simulated`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `inflow_lon` | number |  |  |
| `inflow_lat` | number |  |  |
| `rain_mm_hr` | number |  |  |
| `duration_hours` | number |  |  |
| `manning` | number | `0.035` | Uniform Manning n (s m^-1/3); reported as an assumption |
| `max_cells` | integer | `40000` |  |
| `frame_minutes` | number | `15` |  |
| `boundary` | string (outflow, wall, open) | `"outflow"` |  |

## Methods
Keep the skill's default `scheme: muscl`; `rusanov` is more diffusive and serves only as a quick check.

### 2-D shallow-water equations, finite-volume Godunov scheme (FluxCell) (`flood.swe2d_godunov`)
Resample the DEM to at most max_cells cells; solve the 2-D shallow-water equations with MUSCL-Hancock reconstruction, HLLC Riemann fluxes, hydrostatic reconstruction for wetting and drying, and Manning friction; force with the observed hydrograph at the inflow point and/or uniform rainfall; write the maximum depth, depth frames every frame_minutes and the inundated-area series.
- References: Toro2009 (); Toro1994hllc (); Audusse2004 ()
- Implementations: `skill:hydro-flood-simulation`
- Runs: skill `hydro-flood-simulation`

## Checks
- Justify Manning's n for the land cover or test a range of values.
- Force with instantaneous discharge for the event when available, and state whether daily means or instantaneous values were used.
- The mass balance in the flooded-volume series (inflow, boundary outflow, stored volume) must close; report the closure error.
- `boundary: outflow` lets water leave every edge and `wall` stores it; choose the domain so that the edges do not control the result.

## Reporting
- Domain, DEM source and resulting cell size, inflow point and gage, hydrograph period and time step, rainfall, Manning's n, boundary, scheme, and backend (GPU through WebGPU or the CPU reference).
- Maximum flooded area and volume, maximum depth, arrival time at named places, and the mass-balance error.
- Comparison with any observed extent (`rs.water.extent`) or surveyed high-water marks, with the metric used; without observations, state that the simulation is not validated for this event.

## Pitfalls
- Narrow channels and levees disappear when the DEM is averaged to `max_cells` cells.
- Without channel bathymetry the DEM underestimates channel conveyance, so floodplain inundation starts too early.
- A simulated extent is not a flood-hazard map: one event, one roughness, no infrastructure, no channel bathymetry.
- Compressing the hydrograph (`time_scale`) changes the dynamics; use real time for any reported timing.

## Where its data come from and go
- Fed by: dataset `usgs-3dep-dem`, dataset `copernicus-dem-glo30`, dataset `usgs-nwis-field-measurements`, `geo.dem.condition` (Hydrologic conditioning of a DEM (depression filling or breaching, flat resolution))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 85 analyses that take any series.
