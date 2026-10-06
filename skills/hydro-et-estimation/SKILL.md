---
name: hydro-et-estimation
description: Compute daily reference evapotranspiration (ET0) using the FAO-56 Penman-Monteith equation and perform sensitivity decomposition.
version: 1.1

inputs:
  - id: forcing_parquet
    label: Forcing Parquet Cache
    type: file
    required: false
    formats: [Parquet]
    description: Pre-built df_cache.parquet from the forcing loader. If absent, NetCDF files are read directly.
  - id: meteorological_data
    label: Meteorological NetCDF files
    type: directory
    required: false
    formats: [NetCDF]
    description: Daily AORC or NLDAS NetCDF files if parquet cache is not available.
  - id: lat_deg
    label: Representative Latitude
    type: number
    required: false
    description: Latitude for extraterrestrial radiation computation. Default 31.0 (Louisiana centroid).

outputs:
  - id: et0_timeseries
    label: ET0 Time Series
    path: Analysis/outputs/et0_timeseries.csv
    format: CSV
    description: Daily ET0 for AORC and NLDAS (mm/day).
  - id: sensitivity_table
    label: Sensitivity Decomposition
    path: Analysis/outputs/et0_sensitivity.csv
    format: CSV
    description: OAT table — which forcing variable drives ET0 bias.
  - id: et0_metrics
    label: ET0 Bias Metrics
    path: Analysis/outputs/et0_metrics.csv
    format: CSV
    description: RMSE, r, PBias between AORC and NLDAS ET0.

creates_directories:
  - Analysis/outputs/

requires:
  skills: [hydro-fetch-nldas, hydro-fetch-aorc]
  packages: [numpy, pandas]
  credentials: []
  system: []

handoff_to:
  - skill: hydro-bias-correction
    via: et0_timeseries
    condition: ET0 bias is significant (|PBias| > 5%)
  - skill: hydro-trend-statistics
    via: et0_timeseries
    condition: trend analysis requested
---

> **Run this through HydroClaw's tools, not ad-hoc code.** Capabilities: et.reference (py-pyet, js-hydrolang-hydro). Use `plan_study` (or `find_tools` → `run_hydro_skill` / `run_method`) so the run uses a validated skill or an established package, installs into HydroClaw's private environments, and is recorded in `.hydroclaw/runs/`. The procedure below is method background: use it to choose options and interpret results.

## Preconditions
Check ALL of the following before doing anything. Stop and report clearly if any fail.

- [ ] Data path resolved: read `decisions.data_dir` from `GET /api/projects/workflow`. If not set, check if `Data/raw/aorc/` or `Data/raw/nldas/` exist in the project workspace. If neither, ask the user — do not assume.
- [ ] `df_cache.parquet` exists at the resolved path, OR both `Data/raw/aorc/` and `Data/raw/nldas/` contain NetCDF files — verify with workflow state `completed` list
- [ ] All 7 forcing variables present for at least one dataset: `temp`, `shortwave`, `longwave`, `pressure`, `specific_humidity`, `u_wind`/`wind_2m`, `v_wind` — check by reading one sample NetCDF file
- [ ] Python packages importable: `python -c "import numpy, pandas"`

If `df_cache.parquet` is missing and NetCDF files are also absent, STOP: "Forcing data not found. Run `hydro-fetch-nldas` and `hydro-fetch-aorc` first."


## Already-done check
1. Call `GET /api/projects/workflow?path=<project_path>`
2. If `"hydro-et-estimation"` is in `completed` AND `Analysis/outputs/et0_metrics.csv` exists:
   - Read and report the metrics: RMSE, r, PBias
   - Report the top sensitivity contributor (highest `|mean_contribution_mm_d|`)
   - Ask: "ET0 already computed. Show full results, or re-run?"
   - Do NOT re-run unless the user explicitly says to

## Blocking decision — missing variables
If fewer than 5 of the 7 required forcing variables are available, STOP and notify via `/api/notifications/send-approval-request`:
- `summary`: "ET0 cannot be computed — only N/7 required variables found. Missing: [list]. Proceed with reduced-form ET0 (Hargreaves), or fix data first?"
- Options: `["use-hargreaves", "fix-data-first", "abort"]`
Do not proceed or substitute quietly.

## Completion criteria
This skill is complete when:
- `Analysis/outputs/et0_timeseries.csv` exists and has rows ≥ 80% of forcing data days
- `Analysis/outputs/et0_sensitivity.csv` exists with 6 variable rows
- `Analysis/outputs/et0_metrics.csv` exists
- PATCH `completed: ["hydro-et-estimation"]`, `outputs: { "et0_timeseries": "...", "et0_sensitivity": "...", "et0_metrics": "..." }` to workflow state
- Report to user: RMSE, r, PBias, and top sensitivity contributor

## Skill Contract

### What this skill does
Computes daily reference ET0 (mm/day) using FAO-56 Penman-Monteith for both AORC and NLDAS-3 forcing, computes bias metrics, and decomposes ET0 differences via OAT sensitivity to identify which forcing variable drives the bias.

### What this skill produces
- `Analysis/outputs/et0_timeseries.csv` — daily ET0 for AORC and NLDAS
- `Analysis/outputs/et0_sensitivity.csv` — OAT sensitivity table
- `Analysis/outputs/et0_metrics.csv` — RMSE, r, PBias

### Passing output to the next skill
`hydro-bias-correction` reads `et0_timeseries.csv`. `hydro-trend-statistics` reads the same file.



# FAO-56 Penman-Monteith ET0 Estimation

A skill to compute daily reference evapotranspiration (ET0) using the standard FAO-56 Penman-Monteith equation, and to perform One-at-a-Time (OAT) sensitivity decomposition to attribute ET0 biases to specific forcing variables.

## When to use this skill

**Use this skill when:**
- Calculating daily reference ET0 from gridded or station meteorological data.
- Working with AORC and NLDAS-3 format datasets.
- Diagnosing which input variables drive biases in ET0 between different forcing products.
- Deriving variables like vapor pressure and net radiation from standard inputs.

## Input Variables

The core ET0 computation requires 8 meteorological variables:
- `temp`: Mean temperature [K]
- `shortwave`: Downward shortwave radiation [W/m2]
- `longwave`: Downward longwave radiation [W/m2]
- `pressure`: Surface pressure [Pa]
- `specific_humidity`: Specific humidity [kg/kg]
- `u_wind`: Zonal wind speed at 10m [m/s]
- `v_wind`: Meridional wind speed at 10m [m/s]
- `doy`: Day of year (for extraterrestrial radiation)

## Core PM-ET0 Implementation

The actual FAO-56 Penman-Monteith implementation used in the pipeline:

```python
import numpy as np
import pandas as pd

def sat_vap_pressure(T_C: float | np.ndarray) -> float | np.ndarray:
    return 0.6108 * np.exp((17.27 * T_C) / (T_C + 237.3))

def slope_sat_vap(T_C: float | np.ndarray) -> float | np.ndarray:
    es = sat_vap_pressure(T_C)
    return (4098.0 * es) / (T_C + 237.3) ** 2

def psychrometric_constant(P_kPa: float | np.ndarray) -> float | np.ndarray:
    return 0.000665 * P_kPa

def actual_vap_pressure_from_q(q: float | np.ndarray, P_kPa: float | np.ndarray) -> float | np.ndarray:
    return (q * P_kPa) / (0.622 + 0.378 * q)

def extraterrestrial_radiation(lat_deg: float, doy: int | np.ndarray) -> float | np.ndarray:
    phi   = np.radians(lat_deg)
    dr    = 1 + 0.033 * np.cos(2 * np.pi * doy / 365)
    delta = 0.409 * np.sin(2 * np.pi * doy / 365 - 1.39)
    ws    = np.arccos(-np.tan(phi) * np.tan(delta))
    Ra    = (24 * 60 / np.pi) * 0.0820 * dr * (
        ws * np.sin(phi) * np.sin(delta) +
        np.cos(phi) * np.cos(delta) * np.sin(ws)
    )
    return Ra

def net_radiation(Rs: float | np.ndarray, Rl_down: float | np.ndarray, T_C: float | np.ndarray, ea: float | np.ndarray, Ra: float | np.ndarray, alpha: float = 0.23) -> float | np.ndarray:
    Rs_mj  = Rs      * 0.0864
    Rl_mj  = Rl_down * 0.0864
    Rns = (1 - alpha) * Rs_mj
    Rso = (0.75 + 2e-5 * 50) * Ra
    sigma    = 4.903e-9
    T_K      = T_C + 273.16
    fcd      = np.clip(1.35 * (Rs_mj / Rso) - 0.35, 0.05, 1.0)
    ea_safe  = np.maximum(ea, 0.01)
    Rnl      = sigma * T_K**4 * (0.34 - 0.14 * np.sqrt(ea_safe)) * fcd
    Rn = Rns - Rnl
    return Rn

def pm_et0(T_K, Rs, Rl, P_Pa, q, u2, doy, lat_deg=31.0, G=0.0, return_components=False):
    T_C  = T_K - 273.15
    P_kPa = P_Pa / 1000.0
    es  = sat_vap_pressure(T_C)
    ea  = actual_vap_pressure_from_q(q, P_kPa)
    VPD = np.maximum(es - ea, 0.0)
    Delta = slope_sat_vap(T_C)
    gamma = psychrometric_constant(P_kPa)
    Ra = extraterrestrial_radiation(lat_deg, doy)
    Rn = net_radiation(Rs, Rl, T_C, ea, Ra)
    numer_rad  = 0.408 * Delta * (Rn - G)
    numer_aero = gamma * (900.0 / (T_C + 273.0)) * u2 * VPD
    denom      = Delta + gamma * (1.0 + 0.34 * u2)
    ET0 = (numer_rad + numer_aero) / denom
    ET0 = np.maximum(ET0, 0.0)
    if return_components:
        return {
            'et0': ET0, 'rad_term': numer_rad / denom, 'aero_term': numer_aero / denom,
            'VPD_kPa': VPD, 'Delta': Delta, 'gamma': gamma, 'Rn_MJm2d': Rn, 'ea_kPa': ea, 'es_kPa': es,
        }
    return ET0
```

Note: Wind speed must be scaled from 10m to 2m using the log-law: `u2 = u10 * (4.87 / np.log(67.8 * 10 - 5.42))` where `u10 = np.sqrt(u_wind**2 + v_wind**2)`. Outputs a daily ET0 DataArray.

## OAT Sensitivity Decomposition

To quantify which variable drives ET0 bias between two datasets (e.g., AORC vs NLDAS):

```python
SWAP_VARS = ['temp', 'shortwave', 'longwave', 'pressure', 'specific_humidity', 'wind_2m']

def et0_sensitivity(df: pd.DataFrame, ref: str = 'aorc', eval_: str = 'nldas', lat_deg: float = 31.0) -> pd.DataFrame:
    def _et0(df_row, overrides: dict = {}) -> pd.Series:
        kw = {}
        for v in SWAP_VARS:
            col = overrides.get(v, f'{v}_{ref}')
            if col not in df.columns:
                return pd.Series(np.nan, index=df.index)
            kw[v] = df[col].values
        doy = df.index.day_of_year.values
        return pd.Series(pm_et0(
            T_K=kw['temp'], Rs=kw['shortwave'], Rl=kw['longwave'],
            P_Pa=kw['pressure'], q=kw['specific_humidity'], u2=kw['wind_2m'],
            doy=doy, lat_deg=lat_deg,
        ), index=df.index)

    et0_ref  = compute_et0_series(df, ref,  lat_deg)
    et0_eval = compute_et0_series(df, eval_, lat_deg)
    total_bias = (et0_eval - et0_ref).mean()

    records = []
    for var in SWAP_VARS:
        overrides = {var: f'{var}_{eval_}'}
        et0_swapped = _et0(df, overrides)
        contrib = (et0_swapped - et0_ref).mean()
        records.append({
            'variable': var,
            'mean_contribution_mm_d': round(float(contrib), 4),
            'fraction_of_bias': round(float(contrib / total_bias) if total_bias != 0 else 0, 4),
        })

    return pd.DataFrame(records).sort_values('mean_contribution_mm_d', key=abs, ascending=False)
```

Outputs an OAT sensitivity table with `variable`, `mean_contribution_mm_d`, and `fraction_of_bias`.
