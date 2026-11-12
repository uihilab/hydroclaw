---
name: events.storm_match
description: Extreme events attributed to tropical cyclones passing near a place (Physical oceanography, coastal hydrodynamics and sea level).
---

# Extreme events attributed to tropical cyclones passing near a place

`events.storm_match` · Physical oceanography, coastal hydrodynamics and sea level · events. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- In `other`: `$k<$t,*>[$w]`
- Out `file`: `table<static,$s>[$v]:events`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `radius_km` | number | `300` |  |
| `window_days` | integer | `2` |  |

## Methods

### Attribution by distance and time window (`storm_match.distance`)
For each event date, find the tropical cyclone fixes within a set great-circle distance of the place and a set number of days of the event; attribute the event to the storm whose track passed closest, recording its name, the distance and its intensity at closest approach, and leave events with no such storm unattributed.
- References: Landsea2013 (Landsea, C. W., & Franklin, J. L. (2013). Atlantic hurricane database uncertainty and presentation of a new database format. Monthly Weather Review, 141(10), 3576-3592.)
- Implementations: `python:pandas.merge_asof`
- Runs: library script `python/storm_match.distance.py`, tested: Gulf compound flooding case study script, rewritten 2026-11-05 to take the gauge position from the fetch record instead of the CO-OPS metadata API
