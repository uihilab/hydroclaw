---
name: fetch.sparrow
description: USGS SPARROW modelled loads and yields by reach catchment (Water quality).
---

# USGS SPARROW modelled loads and yields by reach catchment

`fetch.sparrow` · Water quality · Water-quality samples, sensors, assessments and model outputs. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `table<static,region>[$v]:loads`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `region` | string |  | SPARROW regional model (e.g. Midwest, Northeast, Southeast, Southwest, Pacific) |
| `base_year` | integer | `2012` |  |
| `constituent` | string (total_nitrogen, total_phosphorus, suspended_sediment, streamflow) |  |  |

## Methods
No method yet.

## Datasets

### USGS SPARROW modelled nutrient and sediment loads and yields by reach catchment (regional models) (`usgs-sparrow`)
USGS. Conterminous United States (regional models), Base years 2002 and 2012 (long-term mean). Cite Smith1997, Schwarz2006.
