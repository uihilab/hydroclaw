---
name: fetch.streamflow.daily
description: Daily values at a gage (discharge by default; stage with parameter_code 00065) (Land hydrology).
---

# Daily values at a gage (discharge by default; stage with parameter_code 00065)

`fetch.streamflow.daily` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<daily,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |
| `sites` | string[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |
| `parameter_code` | string | `"00060"` |  |
| `source` | string (nwis, camels, grdc) | `"nwis"` |  |

## Methods

### USGS Water Data daily values (`fetch.nwis_daily`)
Request daily mean values for the site and parameter code (00060 discharge, 00065 gage height) from the USGS Water Data OGC API; keep approval and qualification codes; convert ft3/s to m3/s and ft to m.
- References: USGS_NWIS (); HirschDeCicco2015 ()
- Implementations: `r:dataRetrieval::read_waterdata_daily`, `python:dataretrieval.waterdata.get_daily`
- Validation sources: published: USGS NWIS legacy web service values for the same site (checked for hydro-fetch-usgs, USGS 01646500)
- Runs: through `hydro-fetch-usgs` (no separate library entry)

### CAMELS-US daily streamflow (`fetch.camels_discharge`)
Read the CAMELS-US USGS streamflow file of the gauge (ft3/s with quality flags); set the missing-value code (-999) to missing; convert to m3/s.
- References: Newman2015 (Newman, A. J., Clark, M. P., Sampson, K., Wood, A., Hay, L. E., Bock, A., et al. (2015). Development of a large-sample watershed-scale hydrometeorological data set for the contiguous USA: Data set characteristics and assessment of regional variability in hydrologic model performance. Hydrology and Earth System Sciences, 19, 209–223.); Addor2017 (Addor, N., Newman, A. J., Mizukami, N., & Clark, M. P. (2017). The CAMELS data set: Catchment attributes and meteorology for large-sample studies. Hydrology and Earth System Sciences, 21, 5293–5313.)
- Implementations: `python:neuralhydrology.datasetzoo.camelsus.load_camels_us_discharge`, `python:pygeohydro.get_camels`
- Validation sources: cross_implementation: CAMELS files versus USGS daily values for the same gauge and period
- Runs: through `hydro-fetch-usgs` (no separate library entry)

Skills that run this capability: `hydro-fetch-usgs` (validated).

## Datasets

### USGS daily mean discharge (`usgs-nwis-daily-discharge`)
U.S. Geological Survey. U.S. streamgages (about 10,000 active), 1880s–present, daily. Cite USGS_NWIS.
- Units are ft3 s-1 (canonical discharge is m3 s-1, x0.0283168); state the unit in every table and figure.
- Separate approved (A) from provisional (P) values; publication analyses use approved data or say otherwise. Ice-affected days carry estimated values (qualifier e or Ice).
- Daily means understate instantaneous peaks: use the annual peak file for flood frequency, not maxima of daily means, unless the study says so.
- Water years run October to September. Regulation, diversions and urbanization violate stationarity; check site remarks.
- The underestimate of instantaneous peaks by daily-mean maxima is largest in small basins.

### USGS daily mean gage height (`usgs-nwis-daily-stage`)
U.S. Geological Survey. U.S. streamgages, varies by site–present, daily. Cite USGS_NWIS.

### CAMELS-US daily streamflow (`camels-us-streamflow`)
NCAR. 671 CONUS basins, 1980–2014, daily. Cite Newman2015.

### GRDC daily river discharge (`grdc-daily`)
Global Runoff Data Centre (BfG, under WMO). About 10,000 stations worldwide (where released), 1800s–present, varies by station, daily. Access needs credentials (form). Cite GRDC.
