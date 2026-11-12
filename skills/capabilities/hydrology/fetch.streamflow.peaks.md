---
name: fetch.streamflow.peaks
description: Annual peak streamflow (water-year maxima with qualification codes) (Land hydrology).
---

# Annual peak streamflow (water-year maxima with qualification codes)

`fetch.streamflow.peaks` · Land hydrology · Fetching observations, catalogs and basin geometry. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `series<annual,$s>[discharge]:block_max`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `site` | string |  |  |
| `sites` | string[] |  |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### USGS annual peak streamflow (`fetch.nwis_peaks`)
Request the annual peak file for the site(s); keep the water year, peak discharge and peak qualification codes (historic, regulated, estimated); convert to m3/s.
- References: USGS_NWIS (); HirschDeCicco2015 ()
- Implementations: `r:dataRetrieval::read_waterdata_peaks`, `python:dataretrieval.waterdata.get_peaks`
- Validation sources: published: USGS NWIS peak-flow file, USGS 01646500, 95 peaks (checked for hydro-fetch-usgs)
- Runs: through `hydro-fetch-usgs` (no separate library entry)

Skills that run this capability: `hydro-fetch-usgs` (validated).

## Datasets

### USGS annual peak streamflow (`usgs-nwis-peaks`)
U.S. Geological Survey. U.S. streamgages and crest-stage gages, historic peaks to present, water year. Cite USGS_NWIS.
- Peak qualification codes mark estimates, regulation, dam failure and historic peaks; review them before frequency analysis. At least 20 annual peaks for flood frequency.

## Where its data come from and go
- Feeds: `frequency.flood.annual` (At-site flood frequency from annual peaks), `frequency.flood.low_outliers` (Potentially influential low floods (low-outlier test)), `frequency.flood.nonstationary` (Non-stationary flood frequency: magnification factors and design-life risk), `routing.channel` (Channel flood routing of an inflow hydrograph), `temperature.air_water` (Stream temperature from air temperature (regression and thermal sensitivity))
- Also accepted by 63 analyses that take any series.
