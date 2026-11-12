---
name: qaqc.range
description: Range, spike and flat-line checks with flags (Connectivity).
---

# Range, spike and flat-line checks with flags

`qaqc.range` · Connectivity · Completeness, ranges, gap filling. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `series<$t,$s>[$v]:flagged`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `min` | number |  |  |
| `max` | number |  |  |
| `spike_sd` | number | `6` |  |

## Methods

### Range, spike and flat-line flags (`range.flags`)
Flag values outside physical limits, steps larger than spike_sd standard deviations of the differenced series, and runs of identical values longer than a set length.
- Implementations: `python:pandas.Series.diff`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
