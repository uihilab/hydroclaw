---
name: qaqc.completeness
description: Record length, missing fraction and gaps (Connectivity).
---

# Record length, missing fraction and gaps

`qaqc.completeness` · Connectivity · Completeness, ranges, gap filling. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `$k<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:metrics`

## Methods

### Completeness summary (`completeness.pandas`)
Report first and last dates, expected and present steps, missing fraction, longest gap, and complete years.
- Implementations: `python:pandas.DataFrame.isna`
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
