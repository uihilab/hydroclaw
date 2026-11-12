---
name: waves.scatter_diagram
description: Wave climate scatter diagram (joint occurrence of Hs and period) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Wave climate scatter diagram (joint occurrence of Hs and period)

`waves.scatter_diagram` · Physical oceanography, coastal hydrodynamics and sea level · Wave spectra, sea-state parameters, wave climate and environmental contours. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[significant_wave_height,$v]`
- Out `file`: `table<static,$s>[significant_wave_height,$v,probability]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `hs_bin` | number | `0.5` |  |
| `period_bin` | number | `1` |  |
| `period_var` | string | `"wave_energy_period"` |  |

## Methods

### Joint occurrence table of Hs and period (`scatter.joint_occurrence`)
Use when: Wave climate summary and resource assessment.

Bin sea states by significant wave height and period with fixed bin widths and report the fraction (or count) of sea states per bin.
- References: Holthuijsen2007 (Holthuijsen, L. H. (2007). Waves in oceanic and coastal waters. Cambridge University Press.)
- Implementations: `python:numpy.histogram2d`, `python:pandas.crosstab`
- Validation sources: cross_implementation: numpy.histogram2d versus pandas.crosstab
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Where its data come from and go
- Fed by: dataset `ndbc-stdmet`, `waves.spectral_parameters` (Sea-state parameters from wave spectra (Hm0, Tp, Te, Tm02, energy flux, direction))
- Shared transforms that can prepare its input: `transform.resample`, `transform.rolling`, `transform.align`, `transform.difference`, `transform.block_maxima`, `transform.block_minima`, `transform.climatology`, `transform.anomaly`
- Also accepted by 21 analyses that take any series.
