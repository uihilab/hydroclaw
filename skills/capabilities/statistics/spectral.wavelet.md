---
name: spectral.wavelet
description: Continuous wavelet power spectrum with significance (Statistics).
---

# Continuous wavelet power spectrum with significance

`spectral.wavelet` · Statistics · Spectral and time-frequency analysis. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:spectrum`
- Out `figure`: `figure<static,$s>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `mother` | string (morlet, paul, dog) | `"morlet"` |  |
| `dj` | number | `0.0833` |  |
| `s0` | number |  |  |
| `significance` | number | `0.95` |  |
| `background` | string (red, white) | `"red"` |  |

## Methods

### Continuous wavelet transform with red-noise significance (Torrence and Compo) (`wavelet.torrence_compo`)
Pad the standardized series with zeros, compute the continuous wavelet transform with a Morlet mother wavelet over scales s0·2^(j·dj); test wavelet power against the spectrum of a fitted lag-1 autoregressive (red-noise) background with chi-squared(2) at 95 %; mark the cone of influence and report the time-averaged (global) wavelet spectrum.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: TorrenceCompo1998 (Torrence, C., & Compo, G. P. (1998). A practical guide to wavelet analysis. Bulletin of the American Meteorological Society, 79(1), 61–78.)
- Implementations: `python:pycwt.cwt`, `r:biwavelet::wt`
- Validation sources: published: Torrence and Compo (1998) Nino3 SST wavelet power spectrum (Fig. 1), reproduced by the pycwt tutorial
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Morlet wavelet power with surrogate-series significance (WaveletComp) (`wavelet.waveletcomp`)
Compute Morlet wavelet power of the detrended series; assess significance against power of simulated surrogate series (white noise, AR or shuffled) and report ridges and average power by period.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: TorrenceCompo1998 (Torrence, C., & Compo, G. P. (1998). A practical guide to wavelet analysis. Bulletin of the American Meteorological Society, 79(1), 61–78.); RoschSchmidbauer2018 (Roesch, A., & Schmidbauer, H. (2018). WaveletComp: Computational wavelet analysis (R package). Comprehensive R Archive Network.)
- Implementations: `r:WaveletComp::analyze.wavelet`
- Validation sources: cross_implementation: WaveletComp versus pycwt power on the Nino3 SST series
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Wavelet power figure with the cone of influence and significance contours.

## Pitfalls
- Power in the edge-affected region marked by the cone of influence is an edge artifact.
