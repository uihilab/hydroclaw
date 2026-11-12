---
name: spectral.periodogram
description: Power spectrum (periodogram, Welch, multitaper, Lomb-Scargle) (Statistics).
---

# Power spectrum (periodogram, Welch, multitaper, Lomb-Scargle)

`spectral.periodogram` · Statistics · Spectral and time-frequency analysis. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `series<$t,$s>[$v]`
- Out `file`: `table<static,$s>[$v]:spectrum`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (periodogram, welch, multitaper, lomb_scargle) | `"welch"` |  |
| `detrend` | string (none, constant, linear) | `"linear"` |  |
| `segment_length` | integer |  |  |
| `time_bandwidth` | number | `4` |  |
| `alpha` | number | `0.05` |  |

## Methods

### Raw or smoothed periodogram (`spectrum.periodogram`)
Use when: Short series, tested against red noise.

Remove the mean or linear trend, apply a taper, compute the squared magnitude of the discrete Fourier transform scaled to a one-sided power spectral density; optionally smooth with a Daniell kernel; significance against a fitted AR(1) red-noise background using chi-squared degrees of freedom.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- References: Virtanen2020 ()
- Implementations: `python:scipy.signal.periodogram`, `r:stats::spec.pgram`
- Validation sources: cross_implementation: scipy.signal.periodogram versus R stats::spec.pgram(taper=0, detrend=TRUE) with matching scaling
- Runs: package call `scipy.signal.periodogram`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly flow 1991-2020

### Welch averaged periodogram (`spectrum.welch`)
Use when: Long, regular series where stable estimates are needed.

Split the series into overlapping segments (50 % overlap), taper each with a Hann window, and average the segment periodograms to reduce variance; equivalent degrees of freedom give confidence limits.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- References: Welch1967 (Welch, P. D. (1967). The use of fast Fourier transform for the estimation of power spectra: A method based on time averaging over short, modified periodograms. IEEE Transactions on Audio and Electroacoustics, 15(2), 70–73.)
- Implementations: `python:scipy.signal.welch`
- Validation sources: check_values: Parseval check: integrated Welch PSD equals the series variance; scipy test suite
- Runs: package call `scipy.signal.welch`, tested: 2026-11-08, generic caller through the runner: USGS 01646500 monthly flow 1991-2020

### Thomson multitaper spectrum (`spectrum.multitaper`)
Use when: Line components (tides, annual cycle), tested with the F-test.

Taper the series with K orthogonal discrete prolate spheroidal (Slepian) sequences for time-bandwidth NW; average the eigenspectra with adaptive weights; the F-test identifies line components; jackknife or chi-squared limits give confidence.
- Assumes Regular sampling interval: checked by `qaqc.completeness`
- Assumes Gaps are absent or below the method's limit: checked by `qaqc.completeness`
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- References: Thomson1982 (Thomson, D. J. (1982). Spectrum estimation and harmonic analysis. Proceedings of the IEEE, 70(9), 1055–1096.)
- Implementations: `python:multitaper.mtspec.MTSpec`, `r:multitaper::spec.mtm`
- Validation sources: cross_implementation: Python multitaper (Prieto) versus R multitaper::spec.mtm with the same NW and K
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Lomb-Scargle periodogram for uneven sampling (`spectrum.lomb_scargle`)
Use when: Uneven sampling or gaps.

For each trial frequency fit a sinusoid by least squares to the unevenly sampled values (with a time offset that makes sine and cosine terms orthogonal); the normalized reduction in residual variance is the power; false-alarm probabilities give significance.
- Assumes Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`
- References: Lomb1976 (Lomb, N. R. (1976). Least-squares frequency analysis of unequally spaced data. Astrophysics and Space Science, 39(2), 447–462.); Scargle1982 (Scargle, J. D. (1982). Studies in astronomical time series analysis. II. Statistical aspects of spectral analysis of unevenly spaced data. The Astrophysical Journal, 263, 835–853.)
- Implementations: `python:astropy.timeseries.LombScargle`, `python:scipy.signal.lombscargle`, `r:lomb::lsp`
- Validation sources: cross_implementation: astropy LombScargle versus lomb::lsp on the same uneven sample
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

## Not in the graph yet
- Spectral ratios between two products; the procedure proposed no method id.

## Assumptions and their checks
- Mean and autocovariance constant in time (after any differencing the method applies): checked by `stats.unit_root`, `trend.monotonic`

## Checks
- The series must be equally spaced and complete (`qaqc.completeness`); fill or exclude gaps, or use `spectrum.lomb_scargle`.
- The longest resolvable period is the record length; require at least three to four cycles of a period before calling it a peak.

## Reporting
- Dominant periods with their power, the background model (AR(1) red noise), confidence level, segment length or degrees of freedom, and the detrending applied.

## Pitfalls
- Peaks near the record length are edge artifacts.
