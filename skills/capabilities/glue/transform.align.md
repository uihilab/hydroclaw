---
name: transform.align
description: Align and merge two series on their common dates (Connectivity).
---

# Align and merge two series on their common dates

`transform.align` · Connectivity · Temporal aggregation, windows and alignment. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `other`: `series<$t,$s>[$w]`
- Out `file`: `series<$t,$s>[$v,$w]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `how` | string (inner, outer) | `"inner"` |  |

## Methods

### Join on date (`align.pandas`)
Join the two series on date (inner or outer); columns keep their variable names.
- Implementations: `python:pandas.merge`
- Runs: library script `python/align.pandas.py`, tested: Gulf compound flooding, Galveston/Pensacola/Apalachicola, 1990-2023
