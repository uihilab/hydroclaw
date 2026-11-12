---
name: waterquality.yield
description: Constituent yields: annual loads per unit drainage area (Water quality).
---

# Constituent yields: annual loads per unit drainage area

`waterquality.yield` · Water quality · Constituent loads, flow normalization and yields. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<annual,$s>[constituent_load]:loads`
- In `area`: `table<static,$s>[drainage_area]:attributes (optional)`
- Out `file`: `table<annual,$s>[constituent_yield]:loads`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `drainage_area_km2` | number |  | Used when no area table is connected |

## Methods

### Area-normalized yield (`wq.yield.area_normalized`)
Divide each annual load by the drainage area of its site (km2) to give kg km-2 yr-1.
- Implementations: `python:pandas.DataFrame.div`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `usgs-nwis-site`, dataset `nldi-nhdplus-basins`, `geo.basin.morphometry` (Basin morphometry: area, perimeter, relief, shape ratios, drainage density, Horton ratios), `waterquality.loads` (Daily and annual constituent loads from samples and daily discharge)
- Shared transforms that can prepare its input: `geo.zonal_stats`
- Also accepted by 19 analyses that take any series.
