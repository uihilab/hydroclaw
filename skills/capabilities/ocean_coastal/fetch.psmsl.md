---
name: fetch.psmsl
description: PSMSL revised local reference (RLR) mean sea level files (Physical oceanography, coastal hydrodynamics and sea level).
---

# PSMSL revised local reference (RLR) mean sea level files

`fetch.psmsl` · Physical oceanography, coastal hydrodynamics and sea level · Ocean and coastal data access. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- No inputs: a data source.
- Out `file`: `$k<$t,$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `station` | string |  | PSMSL station id |
| `product` | string (rlr.monthly, rlr.annual) |  |  |

## Methods

### PSMSL RLR file reader (`fetch.psmsl.rlr`)
Download the station's RLR file; parse semicolon-separated year (decimal), value (mm), missing-days and flag columns; set -99999 to missing and convert mm to m relative to the RLR datum.
- References: Holgate2013 (Holgate, S. J., Matthews, A., Woodworth, P. L., Rickards, L. J., Tamisiea, M. E., Bradshaw, E., Foden, P. R., Gordon, K. M., Jevrejeva, S., & Pugh, J. (2013). New data systems and products at the Permanent Service for Mean Sea Level. Journal of Coastal Research, 29(3), 493–504.)
- Implementations: `python:pandas.read_csv`, `r:VulnToolkit::psmsl`
- Runs: library script `python/fetch.psmsl.rlr.py`, tested: PSMSL 1 Brest, rlr.monthly 1807-2025 (2622 rows, 2310 valid) and rlr.annual (217 rows), 3 s each, 2026-11-08

## Datasets

### PSMSL RLR monthly mean sea level (`psmsl-rlr-monthly`)
Permanent Service for Mean Sea Level. about 1500 tide gauges worldwide, 1807-present (station dependent), monthly. Cite Holgate2013.

### PSMSL RLR annual mean sea level (`psmsl-rlr-annual`)
Permanent Service for Mean Sea Level. about 1500 tide gauges worldwide, 1807-present (station dependent), annual. Cite Holgate2013.
