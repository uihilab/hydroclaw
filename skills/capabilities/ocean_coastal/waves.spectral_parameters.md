---
name: waves.spectral_parameters
description: Sea-state parameters from wave spectra (Hm0, Tp, Te, Tm02, energy flux, direction) (Physical oceanography, coastal hydrodynamics and sea level).
---

# Sea-state parameters from wave spectra (Hm0, Tp, Te, Tm02, energy flux, direction)

`waves.spectral_parameters` · Physical oceanography, coastal hydrodynamics and sea level · Wave spectra, sea-state parameters, wave climate and environmental contours. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[wave_spectral_density]:spectrum`
- Out `file`: `series<$t,$s>[significant_wave_height,wave_peak_period,wave_energy_period,wave_mean_period,wave_energy_flux,wave_direction]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `depth_m` | number |  | Water depth for group velocity; deep water when omitted |
| `fmin` | number |  |  |
| `fmax` | number |  |  |

## Methods

### Spectral-moment sea-state parameters (`waves.spectral_moments`)
Use when: Hm0, Tp, Te, Tm02 and energy flux.

From the variance density spectrum compute frequency moments; Hm0 = 4·sqrt(m0), Te = m-1/m0, Tm02 = sqrt(m0/m2), Tp = 1/frequency of the spectral peak; energy flux sums rho·g·cg·S·df with group velocity from linear dispersion at the given depth.
- References: Holthuijsen2007 (Holthuijsen, L. H. (2007). Waves in oceanic and coastal waters. Cambridge University Press.)
- Implementations: `python:mhkit.wave.resource.significant_wave_height`, `python:wavespectra.specarray.SpecArray.hs`
- Validation sources: published: NDBC standard meteorological WVHT and DPD derived from the same buoy spectra; package_tests: MHKiT wave resource tests
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Directional parameters from directional moments (`waves.directional_moments`)
Use when: Mean direction and directional spread.

From the first-order directional Fourier coefficients compute the mean direction and directional spread at each frequency and integrated over the spectrum (Kuik et al. 1988), with the peak direction at the spectral peak.
- References: Kuik1988 (Kuik, A. J., van Vledder, G. Ph., & Holthuijsen, L. H. (1988). A method for the routine analysis of pitch-and-roll buoy wave data. Journal of Physical Oceanography, 18(7), 1020–1034.)
- Implementations: `python:wavespectra.specarray.SpecArray.dpm`
- Validation sources: published: NDBC standard meteorological MWD for the same buoy
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Reporting
- Frequency band (`fmin`, `fmax`) and water depth.

## Where its data come from and go
- Fed by: dataset `ndbc-spectral-wave`
- Feeds: `waves.environmental_contours` (Environmental contours of joint sea states (Hs with a period)), `waves.scatter_diagram` (Wave climate scatter diagram (joint occurrence of Hs and period))
- Also accepted by 62 analyses that take any series.
