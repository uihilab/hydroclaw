---
name: fetch.storm_tracks
description: Tropical cyclone best tracks (NHC HURDAT2) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Tropical cyclone best tracks (NHC HURDAT2)

`fetch.storm_tracks` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `events<subdaily,global>[wind_speed,sea_level_pressure]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `basin` | string (atlantic, east_pacific) | `"atlantic"` |  |
| `start` | string |  |  |
| `end` | string |  |  |

## Methods

### NHC HURDAT2 best tracks (`hurdat2.nhc`)
Download the National Hurricane Center's HURDAT2 best-track file for the basin and parse each storm's header (identifier, name) and its six-hourly fixes (time, status, latitude, longitude, maximum sustained wind, minimum pressure), keeping storms in the period.
- References: Landsea2013 (Landsea, C. W., & Franklin, J. L. (2013). Atlantic hurricane database uncertainty and presentation of a new database format. Monthly Weather Review, 141(10), 3576-3592.)
- Implementations: `python:tropycal.tracks.TrackDataset`, `python:pandas.read_csv`
- Runs: library script `python/hurdat2.nhc.tropycal.py`, tested: Atlantic HURDAT2 2023-08-01..09-30 (13 storms, 532 track points, 8 s), 2026-11-08; library script `python/hurdat2.nhc.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023

## Datasets

### NHC HURDAT2 Atlantic and Northeast Pacific best tracks (`nhc-hurdat2`)
NOAA National Hurricane Center. North Atlantic and Northeast Pacific basins, 1851 to present (Atlantic), 1949 to present (Northeast Pacific), six-hourly fixes. Cite Landsea2013.
