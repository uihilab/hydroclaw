---
name: hydro-spectral-intermittency
description: Periodicity (spectra, wavelets, coherence, decomposition) and precipitation or streamflow intermittency and seasonality; use for cycles, wet/dry spells, timing.
---

# Spectral, Intermittency and Seasonality Analysis

## Tools
- Spectra: `spectral.periodogram` (scipy, multitaper, astropy), `spectral.wavelet` (pycwt, biwavelet, WaveletComp), `spectral.coherence` (two series), `timeseries.decomposition` (MSTL, SSA, EEMD), `dependence.lagged_correlation`.
- Preparation: `transform.resample` (`hydro-resample`), `transform.deseasonalize`, `transform.detrend`, `transform.domain_mean` (`hydro-dataset-aggregate`) for gridded products.
- Precipitation intermittency: `climate.extremes.precipitation` (ETCCDI SDII, R10mm, R20mm, CDD, CWD, PRCPTOT, R95pTOT; xclim, icclim; `wet_day_threshold` 1 mm). Streamflow intermittency: zero-flow frequency in `streamflow.signatures` (`sig.camels`).
- Sequence: `find_tools "wavelet"` (or "spectrum", "precipitation indices") → `plan_study` with `goal {capability: ...}` and `forEach` over datasets → `run_plan`. No validated compute skill covers this domain yet; plans use package methods, run through `run_method` with the `method_id`.

## Choosing a method
| Option (method id) | When to use | References |
|---|---|---|
| Welch periodogram (`spectrum.welch`) | Long, regular series; stable estimates | Welch1967 |
| Raw or smoothed periodogram (`spectrum.periodogram`) | Short series; red-noise significance | Virtanen2020 |
| Multitaper (`spectrum.multitaper`) | Line components (tides, annual cycle) with an F-test | Thomson1982 |
| Lomb–Scargle (`spectrum.lomb_scargle`) | Uneven sampling or gaps | Lomb1976, Scargle1982 |
| Continuous wavelet (`wavelet.torrence_compo`) | Periodicities that change over time | TorrenceCompo1998 |
| Wavelet coherence (`wavelet.coherence`) | Shared periods and phase between two series (e.g. rainfall and an index) | Grinsted2004 |
| SSA or EEMD (`decomp.ssa`, `decomp.eemd`) | Separate trend and oscillatory modes | GolyandinaKorobeynikov2014, WuHuang2009 |
| Pre-whitened cross-correlation (`ccf.prewhitened`) | Lagged response without spurious correlation | Haugh1976, Box2008 |
| ETCCDI precipitation indices (`etccdi.precipitation`) | Wet-day intensity, spell maxima, heavy-rain share | Zhang2011, Bourgault2023 |

No tool yet: wet-day and dry-day fractions with mean spell lengths, spectral ratios between two products, and circular statistics of seasonality (mean day of year and concentration R). Follow step 4 of CLAUDE.md: `run_method` with pandas or scipy for a one-off, `register_skills` if it will be reused.

## Data and checks
- Spectral methods assume `equally_spaced` and `complete` (`qaqc.completeness`); fill or exclude gaps, or use Lomb–Scargle. `weakly_stationary` has no automatic diagnostic: detrend first and check with `stats.unit_root` (ADF, KPSS).
- Record length: the longest resolvable period is the record length; require at least three to four cycles of a period before calling it a peak.
- Intermittency: daily precipitation in mm; one wet-day threshold (1 mm by default) across all products; `complete` checked per year.
- Circular seasonality statistics map day of year to an angle on a 365-day circle, weight by amount, and need at least five days with non-zero weight.

## Reporting
- Spectra: dominant periods with power, the background model (AR(1) red noise), confidence level, segment length or degrees of freedom, and the detrending applied.
- Wavelets: power or coherence figure with cone of influence and significance contours; phase arrows for coherence.
- Intermittency table per dataset: wet-day threshold, wet-day fraction, SDII, CDD, CWD, R95pTOT, PRCPTOT. Seasonality: mean day of year and R.
- Methods text comes from the run record.

## Pitfalls
- Hydroclimate series are red; testing against white noise makes every low-frequency bump significant.
- The annual cycle dominates raw spectra; deseasonalize before looking for interannual signals.
- Wavelet power inside the cone of influence and periodogram peaks near the record length are edge artifacts.
- Gridded products average over cells, so they show more wet days and lower intensities than gauges; compare like with like or regrid first.
- Wet-day statistics are sensitive to the threshold and to drizzle in reanalyses; report the threshold with every number.
- A circular mean date with low concentration R (near 0) carries little information; report R alongside it.
