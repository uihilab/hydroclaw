---
name: qaqc.gap_fill
description: Fill short gaps (interpolation, regression on a neighbour, or climatology) (Connectivity).
---

# Fill short gaps (interpolation, regression on a neighbour, or climatology)

`qaqc.gap_fill` · Connectivity · Completeness, ranges, gap filling. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `neighbour`: `series<$t,$s>[$v] (optional)`
- Out `file`: `series<$t,$s>[$v]:filled`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (linear, regression, climatology) | `"linear"` |  |
| `max_gap` | integer | `7` |  |

## Methods

### Linear interpolation of short gaps (`gap_fill.interp`)
Interpolate linearly across gaps up to max_gap steps; longer gaps stay missing; filled values are flagged.
- Implementations: `python:pandas.Series.interpolate`
- Runs: package call `pandas.Series.interpolate`, tested: 2026-11-08, generic caller through the runner: CO-OPS 8771450 daily mean water level Aug-Oct 2008 (no gaps in that record; output equals pandas directly)
