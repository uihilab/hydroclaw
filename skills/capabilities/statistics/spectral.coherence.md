---
name: spectral.coherence
description: Cross-spectrum and coherence of two series (wavelet or Fourier) (Statistics).
---

# Cross-spectrum and coherence of two series (wavelet or Fourier)

`spectral.coherence` · Statistics · Spectral and time-frequency analysis. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- In `other`: `series<$t,*>[$w]`
- Out `file`: `table<static,$s>[$v,$w]:spectrum`
- Out `figure`: `figure<static,$s>[]`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (wavelet_coherence, cross_wavelet, welch) | `"wavelet_coherence"` |  |
| `significance` | number | `0.95` |  |
| `n_surrogates` | integer | `300` |  |

## Methods

### Wavelet coherence with Monte Carlo significance (Grinsted et al.) (`wavelet.coherence`)
Use when: Shared periods and phase between two series, e.g. rainfall and a climate index.

Compute both continuous wavelet transforms; wavelet coherence is the smoothed squared cross-wavelet magnitude normalized by the smoothed individual powers; relative phase arrows show lead or lag; significance comes from Monte Carlo pairs of AR(1) surrogates with the same lag-1 autocorrelations.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Grinsted2004 (Grinsted, A., Moore, J. C., & Jevrejeva, S. (2004). Application of the cross wavelet transform and wavelet coherence to geophysical time series. Nonlinear Processes in Geophysics, 11(5/6), 561–566.); TorrenceCompo1998 (Torrence, C., & Compo, G. P. (1998). A practical guide to wavelet analysis. Bulletin of the American Meteorological Society, 79(1), 61–78.)
- Implementations: `python:pycwt.wct`, `r:biwavelet::wtc`, `r:WaveletComp::analyze.coherency`
- Validation sources: published: Grinsted et al. (2004) Arctic Oscillation versus Baltic maximum sea-ice extent example data (original wavelet-coherence toolbox)
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Cross-wavelet transform (`wavelet.cross`)
Multiply one wavelet transform by the complex conjugate of the other; cross-wavelet power shows common high power and its phase shows relative lead or lag; significance against the product of two red-noise backgrounds.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- References: Grinsted2004 (Grinsted, A., Moore, J. C., & Jevrejeva, S. (2004). Application of the cross wavelet transform and wavelet coherence to geophysical time series. Nonlinear Processes in Geophysics, 11(5/6), 561–566.)
- Implementations: `python:pycwt.xwt`, `r:biwavelet::xwt`
- Validation sources: cross_implementation: pycwt.xwt versus biwavelet::xwt
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Magnitude-squared coherence and phase (Welch) (`coherence.welch`)
Estimate auto- and cross-spectra by Welch segment averaging; coherence is |Pxy|^2/(Pxx·Pyy) with phase from the cross-spectrum; the significance level of zero coherence follows from the number of segments.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- References: Welch1967 (Welch, P. D. (1967). The use of fast Fourier transform for the estimation of power spectra: A method based on time averaging over short, modified periodograms. IEEE Transactions on Audio and Electroacoustics, 15(2), 70–73.)
- Implementations: `python:scipy.signal.coherence`, `r:stats::spec.pgram`
- Validation sources: cross_implementation: scipy.signal.coherence versus R spec.pgram coherency (smoothed periodogram) on the same pair
- Runs: package call `scipy.signal.coherence`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 vs 01668000 monthly flow

## Assumptions and their checks
- Regular sampling interval: checked by `qaqc.completeness`
- Gaps are absent or below the method's limit: checked by `qaqc.completeness`

## Reporting
- Coherence figure with the cone of influence, significance contours and phase arrows.
