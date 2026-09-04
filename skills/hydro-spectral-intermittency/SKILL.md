---
name: hydro-spectral-intermittency
description: Analyze time series periodicities, precipitation intermittency metrics, and seasonal phasing.
version: 1.0

inputs:
  - id: time_series
    label: Daily Precipitation Time Series
    type: file
    required: true
    formats: [NetCDF, CSV]
    description: Daily precipitation dataset for intermittency and spectral analysis

outputs:
  - id: spectral_peaks
    label: Spectral Peaks
    path: Analysis/outputs/
    format: CSV
    description: Dominant periodicities and FFT power spectra
  - id: intermittency_comparison
    label: Intermittency Metrics
    path: Analysis/outputs/
    format: CSV
    description: Metrics like wet-day fraction and mean wet-day intensity

creates_directories:
  - Analysis/outputs/

requires:
  skills: []
  packages: [numpy, pandas, scipy]
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
This skill calculates FFT-based power spectra to identify dominant periodicities, computes daily precipitation intermittency metrics, and utilizes circular statistics for determining seasonal distribution phases.

### What you need before running this skill
1. Daily time series data for analysis
2. Installed Python packages: numpy, pandas, scipy

### What this skill produces
- Spectral peaks and ratios, located in Analysis/outputs/ (CSV)
- Intermittency metrics comparison, located in Analysis/outputs/ (CSV)

### Directory structure created
```
Analysis/
  outputs/
```

### Passing output to the next skill
Read the CSV summaries in Analysis/outputs/ for downstream reporting or plotting.

# Spectral & Intermittency Analysis

A skill combining FFT-based power spectra of monthly time series with daily precipitation intermittency analysis and circular statistics for seasonal phasing.

## When to use this skill

**Use this skill when:**
- Identifying dominant periodicities (e.g., annual vs. semi-annual peaks).
- Comparing precipitation intermittency between datasets (e.g., AORC vs NLDAS).
- Computing seasonal distribution phases using circular mean DOY.
- Generating output summaries like `spectral_peaks.csv`, `spectral_ratios.csv`, and `intermittency_comparison.csv`.

## Spectral Analysis

Calculates one-sided FFT power spectrum and spectral ratios `R_spectral(f) = P_NLDAS(f) / P_AORC(f)`.

```python
import numpy as np
import pandas as pd
from scipy import signal

def power_spectrum(series: pd.Series, detrend: bool = True) -> pd.DataFrame:
    x = series.dropna().values.astype(float)
    n = len(x)
    if n < 12: return pd.DataFrame()
    if detrend: x = signal.detrend(x, type='linear')
    window = np.hanning(n)
    x = x * window
    fft_vals  = np.fft.rfft(x)
    power     = (np.abs(fft_vals) ** 2) / n
    freqs     = np.fft.rfftfreq(n)
    periods   = np.where(freqs > 0, 1.0 / freqs, np.inf)
    total = power.sum()
    return pd.DataFrame({
        'period_months'   : np.round(periods, 2),
        'frequency'       : np.round(freqs, 6),
        'power'           : np.round(power, 6),
        'relative_power'  : np.round(power / total, 6) if total > 0 else np.zeros_like(power),
    }).sort_values('period_months')
```

## Intermittency Metrics

Computes wet-day fraction (P >= 1.0 mm/day), dry-day fraction, mean wet-day intensity, P90 intensity, intense fraction, and spell lengths.

```python
WET_THRESHOLD_MM = 1.0

def _spell_lengths(binary: np.ndarray) -> list[int]:
    lengths, count = [], 0
    for v in binary:
        if v: count += 1
        elif count > 0:
            lengths.append(count)
            count = 0
    if count > 0: lengths.append(count)
    return lengths if lengths else [0]

def intermittency_stats(series: pd.Series, threshold: float = WET_THRESHOLD_MM) -> dict:
    vals = series.dropna().values
    if len(vals) < 10: return {}
    wet = vals >= threshold
    dry = ~wet
    wet_vals = vals[wet]
    p90 = float(np.percentile(wet_vals, 90)) if wet_vals.size > 0 else np.nan
    wet_spells = _spell_lengths(wet)
    dry_spells = _spell_lengths(dry)
    return {
        'n_days'          : int(len(vals)),
        'wet_day_frac'    : round(float(wet.mean()), 4),
        'dry_day_frac'    : round(float(dry.mean()), 4),
        'wet_mean_mm'     : round(float(wet_vals.mean()), 3) if wet_vals.size else np.nan,
        'wet_spell_mean'  : round(float(np.mean(wet_spells)), 2),
        'wet_spell_max'   : int(max(wet_spells)),
        'dry_spell_mean'  : round(float(np.mean(dry_spells)), 2),
        'dry_spell_max'   : int(max(dry_spells)),
        'P90_intensity_mm': round(float(p90), 3),
        'frac_intense'    : round(float((vals[vals >= p90]).sum() / vals.sum()), 4) if vals.sum() > 0 else np.nan,
        'total_mm'        : round(float(vals.sum()), 1),
    }
```

## Circular Statistics

Maps DOY to a unit angle to compute circular mean DOY and concentration R.

```python
def to_circular_angle(doy: np.ndarray) -> np.ndarray:
    return 2 * np.pi * (doy - 1) / 365.0

def circular_mean_doy(weights: np.ndarray, doys: np.ndarray) -> dict:
    weights, doys = np.asarray(weights, dtype=float), np.asarray(doys, dtype=float)
    mask = np.isfinite(weights) & np.isfinite(doys) & (weights > 0)
    if mask.sum() < 5:
        return dict(mean_doy=np.nan, R=np.nan, circular_variance=np.nan, circular_std_days=np.nan)
    w, theta = weights[mask], to_circular_angle(doys[mask])
    C, S = np.sum(w * np.cos(theta)) / np.sum(w), np.sum(w * np.sin(theta)) / np.sum(w)
    R = float(np.sqrt(C**2 + S**2))
    mean_angle = float(np.arctan2(S, C))
    if mean_angle < 0: mean_angle += 2 * np.pi
    return dict(
        mean_doy = round(float(mean_angle / (2 * np.pi) * 365 + 1), 1),
        R = round(R, 4),
        circular_variance = round(float(1 - R), 4),
        circular_std_days = round(float(np.sqrt(-2 * np.log(R)) * 365 / (2 * np.pi)) if R > 0 else np.nan, 1),
    )
```
