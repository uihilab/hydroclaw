---
name: tide.lowpass
description: Tide-killing low-pass filter (sub-tidal sea level) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Tide-killing low-pass filter (sub-tidal sea level)

`tide.lowpass` · Physical oceanography, coastal hydrodynamics and sea level · Tidal harmonic analysis, prediction, datums, low-pass filtering and surge separation. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `series<{output_freq},$s>[$v]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `output_freq` | string (hourly, daily) | `"hourly"` |  |
| `cutoff_hours` | number | `40` |  |

## Methods

### Godin 24-24-25 hour running-mean filter (`lowpass.godin`)
Use when: Sub-tidal level when a sharp cutoff is not needed.

Apply successive centred running means of 24, 24 and 25 hours to hourly values, which suppresses diurnal and semidiurnal tides; drop values within 36 hours of each end or gap.
- References: PughWoodworth2014 (Pugh, D., & Woodworth, P. (2014). Sea-level science: Understanding tides, surges, tsunamis and mean sea-level changes. Cambridge University Press.)
- Implementations: `python:pandas.DataFrame.rolling`
- Validation sources: cross_implementation: Godin filter versus Lanczos 40-hour low-pass on the same record
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Lanczos low-pass filter (`lowpass.lanczos`)
Use when: Sub-tidal level when a sharp cutoff (about 40 h) matters.

Convolve hourly values with Lanczos-windowed sinc weights for the cutoff period (typically 40 hours); the number of weights sets the transition width.
- References: Duchon1979 (Duchon, C. E. (1979). Lanczos filtering in one and two dimensions. Journal of Applied Meteorology, 18(8), 1016–1022.)
- Implementations: `python:oceans.filters.lanc`
- Validation sources: cross_implementation: Lanczos versus Godin filter response
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Doodson X0 filter (daily mean sea level) (`lowpass.doodson_x0`)
Apply the 39-hour symmetric Doodson X0 weights to hourly values centred on noon of each day to obtain daily mean sea level free of the main tidal constituents.
- References: PughWoodworth2014 (Pugh, D., & Woodworth, P. (2014). Sea-level science: Understanding tides, surges, tsunamis and mean sea-level changes. Cambridge University Press.)
- Validation sources: published: UHSLC research-quality daily sea level
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`
