"""
et_calc.py — FAO-56 Penman-Monteith Reference Evapotranspiration
=================================================================
Computes daily ET₀ (mm/day) from standard meteorological forcing variables.
Also provides sensitivity decomposition: which variable drives ET₀ bias?

Reference: Allen et al. (1998), FAO Irrigation and Drainage Paper No. 56.
"""

import numpy as np
import pandas as pd


# ── Core PM-ET₀ ───────────────────────────────────────────────────────────────

def sat_vap_pressure(T_C: float | np.ndarray) -> float | np.ndarray:
    """Saturation vapor pressure [kPa] from temperature [°C]. FAO eq. 11."""
    return 0.6108 * np.exp((17.27 * T_C) / (T_C + 237.3))


def slope_sat_vap(T_C: float | np.ndarray) -> float | np.ndarray:
    """Slope of saturation vapor pressure curve Δ [kPa/°C]. FAO eq. 13."""
    es = sat_vap_pressure(T_C)
    return (4098.0 * es) / (T_C + 237.3) ** 2


def psychrometric_constant(P_kPa: float | np.ndarray) -> float | np.ndarray:
    """Psychrometric constant γ [kPa/°C]. FAO eq. 8."""
    return 0.000665 * P_kPa


def actual_vap_pressure_from_q(
    q: float | np.ndarray,
    P_kPa: float | np.ndarray
) -> float | np.ndarray:
    """
    Actual vapor pressure eₐ [kPa] from specific humidity [kg/kg] and pressure [kPa].
    eₐ = q·P / (0.622 + 0.378·q)
    """
    return (q * P_kPa) / (0.622 + 0.378 * q)


def extraterrestrial_radiation(lat_deg: float, doy: int | np.ndarray) -> float | np.ndarray:
    """
    Extraterrestrial radiation Ra [MJ/m²/day]. FAO eq. 21.
    lat_deg: latitude in degrees (scalar for spatial-mean datasets).
    doy    : day of year (1–366).
    """
    phi   = np.radians(lat_deg)
    dr    = 1 + 0.033 * np.cos(2 * np.pi * doy / 365)
    delta = 0.409 * np.sin(2 * np.pi * doy / 365 - 1.39)
    ws    = np.arccos(-np.tan(phi) * np.tan(delta))
    Ra    = (24 * 60 / np.pi) * 0.0820 * dr * (
        ws * np.sin(phi) * np.sin(delta) +
        np.cos(phi) * np.cos(delta) * np.sin(ws)
    )
    return Ra  # MJ/m²/day


def net_radiation(Rs: float | np.ndarray,
                  Rl_down: float | np.ndarray,
                  T_C: float | np.ndarray,
                  ea: float | np.ndarray,
                  Ra: float | np.ndarray,
                  alpha: float = 0.23) -> float | np.ndarray:
    """
    Net radiation Rn [MJ/m²/day]. FAO eqs. 38-39.
      Rs      : downward shortwave [W/m²] → converted to MJ/m²/day internally
      Rl_down : downward longwave  [W/m²]
      T_C     : mean temperature [°C]
      ea      : actual vapor pressure [kPa]
      Ra      : extraterrestrial radiation [MJ/m²/day]
      alpha   : albedo (grass reference = 0.23)
    """
    # W/m² → MJ/m²/day: multiply by 0.0864
    Rs_mj  = Rs      * 0.0864
    Rl_mj  = Rl_down * 0.0864

    Rns = (1 - alpha) * Rs_mj                # net shortwave

    # Clear-sky radiation Rso (FAO eq. 37)
    Rso = (0.75 + 2e-5 * 50) * Ra   # using a representative elevation 50 m

    # Net longwave radiation (FAO eq. 39; Stefan-Boltzmann = 4.903e-9 MJ/K4/m2/day)
    sigma    = 4.903e-9
    T_K      = T_C + 273.16
    fcd      = np.clip(1.35 * (Rs_mj / Rso) - 0.35, 0.05, 1.0)
    ea_safe  = np.maximum(ea, 0.01)
    Rnl      = sigma * T_K**4 * (0.34 - 0.14 * np.sqrt(ea_safe)) * fcd

    Rn = Rns - Rnl
    return Rn


def pm_et0(
    T_K: float | np.ndarray,       # temperature [K]
    Rs: float | np.ndarray,         # shortwave radiation [W/m²]
    Rl: float | np.ndarray,         # longwave radiation [W/m²]
    P_Pa: float | np.ndarray,       # pressure [Pa]
    q: float | np.ndarray,          # specific humidity [kg/kg]
    u2: float | np.ndarray,         # wind speed at 2 m [m/s]
    doy: int | np.ndarray,          # day of year
    lat_deg: float = 31.0,          # representative latitude
    G: float = 0.0,                 # soil heat flux (≈0 for daily)
    return_components: bool = False,
) -> float | np.ndarray | dict:
    """
    FAO-56 Penman-Monteith Reference ET₀ [mm/day].

    Parameters
    ----------
    T_K    : temperature [K]
    Rs     : shortwave [W/m²]
    Rl     : longwave  [W/m²]
    P_Pa   : surface pressure [Pa]
    q      : specific humidity [kg/kg]
    u2     : wind speed at 2 m [m/s]
    doy    : day of year
    lat_deg: representative latitude for Ra computation
    G      : soil heat flux (0 for daily)
    return_components : if True, return dict with ET0, Rad term, Aero term, VPD, γ, Δ

    Returns
    -------
    ET₀ in mm/day (or dict if return_components=True)
    """
    T_C  = T_K - 273.15
    P_kPa = P_Pa / 1000.0

    es  = sat_vap_pressure(T_C)
    ea  = actual_vap_pressure_from_q(q, P_kPa)
    VPD = np.maximum(es - ea, 0.0)
    Delta = slope_sat_vap(T_C)
    gamma = psychrometric_constant(P_kPa)

    Ra = extraterrestrial_radiation(lat_deg, doy)
    Rn = net_radiation(Rs, Rl, T_C, ea, Ra)

    # FAO-56 eq. 6
    numer_rad  = 0.408 * Delta * (Rn - G)
    numer_aero = gamma * (900.0 / (T_C + 273.0)) * u2 * VPD
    denom      = Delta + gamma * (1.0 + 0.34 * u2)

    ET0 = (numer_rad + numer_aero) / denom
    ET0 = np.maximum(ET0, 0.0)   # physical lower bound

    if return_components:
        return {
            'et0'        : ET0,
            'rad_term'   : numer_rad  / denom,
            'aero_term'  : numer_aero / denom,
            'VPD_kPa'    : VPD,
            'Delta'      : Delta,
            'gamma'      : gamma,
            'Rn_MJm2d'   : Rn,
            'ea_kPa'     : ea,
            'es_kPa'     : es,
        }
    return ET0


# ── Compute ET₀ from a DataFrame row ─────────────────────────────────────────

def compute_et0_series(df: pd.DataFrame, suffix: str, lat_deg: float = 31.0) -> pd.Series:
    """
    Compute daily ET₀ from a DataFrame that has columns:
      temp_{suffix}, shortwave_{suffix}, longwave_{suffix},
      pressure_{suffix}, specific_humidity_{suffix}, wind_2m_{suffix}
    suffix = 'aorc' or 'nldas'
    """
    required = ['temp', 'shortwave', 'longwave', 'pressure', 'specific_humidity', 'wind_2m']
    cols = {v: f'{v}_{suffix}' for v in required}
    present = [c for c in cols.values() if c in df.columns]
    if len(present) < len(required):
        missing = [c for c in cols.values() if c not in df.columns]
        print(f'    [et_calc] Missing for {suffix}: {missing}')
        return pd.Series(np.nan, index=df.index)

    doy = df.index.day_of_year.values

    et0 = pm_et0(
        T_K   = df[cols['temp']].values,
        Rs    = df[cols['shortwave']].values,
        Rl    = df[cols['longwave']].values,
        P_Pa  = df[cols['pressure']].values,
        q     = df[cols['specific_humidity']].values,
        u2    = df[cols['wind_2m']].values,
        doy   = doy,
        lat_deg = lat_deg,
    )
    return pd.Series(et0, index=df.index, name=f'et0_{suffix}')


# ── Sensitivity decomposition ─────────────────────────────────────────────────

SWAP_VARS = ['temp', 'shortwave', 'longwave', 'pressure', 'specific_humidity', 'wind_2m']


def et0_sensitivity(df: pd.DataFrame, ref: str = 'aorc', eval_: str = 'nldas',
                    lat_deg: float = 31.0) -> pd.DataFrame:
    """
    Quantify how much of the ET₀ bias (eval − ref) is attributable to each input variable.

    Approach: start from ref ET₀, then swap one variable at a time to the eval value
    and recompute ET₀. The delta in ET₀ per swap is that variable's contribution.

    Returns DataFrame with columns:
      variable, mean_contribution_mm_day, fraction_of_total_bias
    """
    def _et0(df_row, overrides: dict = {}) -> pd.Series:
        """Compute ET₀ with some variables overridden."""
        kw = {}
        for v in SWAP_VARS:
            col = f'{v}_{ref}'
            if v in overrides:
                col = overrides[v]
            if col not in df.columns:
                return pd.Series(np.nan, index=df.index)
            kw[v] = df[col].values
        doy = df.index.day_of_year.values
        return pd.Series(pm_et0(
            T_K   = kw['temp'],
            Rs    = kw['shortwave'],
            Rl    = kw['longwave'],
            P_Pa  = kw['pressure'],
            q     = kw['specific_humidity'],
            u2    = kw['wind_2m'],
            doy   = doy, lat_deg = lat_deg,
        ), index=df.index)

    # Baseline: all ref vars
    et0_ref  = compute_et0_series(df, ref,  lat_deg)
    et0_eval = compute_et0_series(df, eval_, lat_deg)
    total_bias = (et0_eval - et0_ref).mean()

    records = []
    for var in SWAP_VARS:
        overrides = {var: f'{var}_{eval_}'}  # swap just this one var
        et0_swapped = _et0(df, overrides)
        contrib = (et0_swapped - et0_ref).mean()
        records.append({
            'variable'              : var,
            'mean_contribution_mm_d': round(float(contrib), 4),
            'fraction_of_bias'      : round(float(contrib / total_bias) if total_bias != 0 else 0, 4),
        })

    return pd.DataFrame(records).sort_values('mean_contribution_mm_d', key=abs, ascending=False)
