---
name: fetch.basin.timeseries
description: Basin-averaged time series from a large-sample catalog (e.g. CAMELS forcings) (Land hydrology).
---

# Basin-averaged time series from a large-sample catalog (e.g. CAMELS forcings)

`fetch.basin.timeseries` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<daily,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `gauge_id` | string |  |  |
| `product` | string (daymet, maurer, nldas) | `"daymet"` |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### CAMELS-US basin-mean forcings (`fetch.camels_forcing`)
Read the basin-mean daily forcing file (Daymet, Maurer or NLDAS) of the gauge; rename prcp, tmax, tmin, srad, vp, swe to variable ids and convert srad (W m-2 over day length) to MJ m-2 d-1 and vp (Pa) to kPa.
- References: Newman2015 (Newman, A. J., Clark, M. P., Sampson, K., Wood, A., Hay, L. E., Bock, A., et al. (2015). Development of a large-sample watershed-scale hydrometeorological data set for the contiguous USA: Data set characteristics and assessment of regional variability in hydrologic model performance. Hydrology and Earth System Sciences, 19, 209–223.)
- Implementations: `python:neuralhydrology.datasetzoo.camelsus.load_camels_us_forcings`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Datasets

### CAMELS-US basin-mean Daymet forcings (`camels-us-forcing-daymet`)
NCAR. 671 CONUS basins, 1980–2014, daily, basin mean. Cite Newman2015.
