"""
loaders.py — Data loading for all 8 forcing variables
======================================================
Reads AORC and NLDAS processed NetCDF files from the external drive,
applies unit conversions, computes wind speed, and returns clean DataFrames.

All time series are daily spatial-means over the given domain.
"""

import os, glob, re, warnings
import numpy as np
import pandas as pd
import xarray as xr

warnings.filterwarnings('ignore')

# ── Variable mappings ──────────────────────────────────────────────────────────
AORC_VARS = {
    'precip':             ('precip',             'sum'),   # mm/day already
    'temp':               ('temp',               'mean'),  # K
    'shortwave':          ('shortwave',          'mean'),  # W/m²
    'longwave':           ('longwave',           'mean'),  # W/m²
    'pressure':           ('pressure',           'mean'),  # Pa
    'specific_humidity':  ('specific_humidity',  'mean'),  # kg/kg
    'u_wind':             ('u_wind',             'mean'),  # m/s @ 10m
    'v_wind':             ('v_wind',             'mean'),  # m/s @ 10m
}

NLDAS_VARS = {
    'precip':             ('Rainf',   'sum'),    # kg/m²/s → ×86400 for mm/day
    'temp':               ('Tair',    'mean'),   # K
    'shortwave':          ('SWdown',  'mean'),   # W/m²
    'longwave':           ('LWdown',  'mean'),   # W/m²
    'pressure':           ('PSurf',   'mean'),   # Pa
    'specific_humidity':  ('Qair',    'mean'),   # kg/kg
    'u_wind':             ('Wind_E',  'mean'),   # m/s @ 10m
    'v_wind':             ('Wind_N',  'mean'),   # m/s @ 10m
}


def _date_from_aorc(fp: str) -> pd.Timestamp | None:
    m = re.search(r'aorc_(\d{8})_south_states', os.path.basename(fp))
    return pd.to_datetime(m.group(1), format='%Y%m%d') if m else None


def _date_from_nldas(fp: str) -> pd.Timestamp | None:
    m = re.search(r'(\d{8})_southern', os.path.basename(fp))
    return pd.to_datetime(m.group(1), format='%Y%m%d') if m else None


def _wind_speed(u: float, v: float) -> float:
    """Resultant wind speed at 10 m."""
    return float(np.sqrt(u**2 + v**2))


def _wind_2m(ws10: float) -> float:
    """FAO-56 log-law correction: wind at 10 m → 2 m."""
    return float(ws10 * (4.87 / np.log(67.8 * 10 - 5.42)))


def _load_one_nc(fp: str, var_map: dict, is_nldas: bool) -> dict:
    """
    Open one NetCDF file, extract spatial means for available variables,
    apply unit conversions, return dict.

    Robustness
    ----------
    * Handles (lat,lon), (1,lat,lon), (time,lat,lon) arrays correctly.
      Precip: nansum over the time axis (daily accumulated total).
      All others: nanmean over the time axis (average state).
    * Uses np.nanmean over the spatial grid so NaN masked pixels
      (ocean, out-of-domain) are not included in the area mean — exactly
      what load_spatial_grid does in phase 7.
    * Unit conversion applied per variable, even for AORC, based on the
      'units' attribute in the file (not just the is_nldas flag).
    """
    row = {}
    try:
        with xr.open_dataset(fp) as ds:
            for std_name, (raw_name, agg) in var_map.items():
                if raw_name not in ds:
                    continue

                da  = ds[raw_name]
                arr = da.values.astype(float)
                units = str(da.attrs.get('units', ''))

                # Collapse time dimension if present
                if arr.ndim == 3:
                    if std_name == 'precip' and agg == 'sum':
                        arr_2d = np.nansum(arr, axis=0)   # accumulate time steps
                    else:
                        arr_2d = np.nanmean(arr, axis=0)  # average time steps
                else:
                    arr_2d = arr.squeeze()
                # Reject known corrupted geometries from bad clipping
                if arr_2d.shape == (1071, 3161):
                    return {}

                # Spatial nanmean — NaN masked region not included
                val = float(np.nanmean(arr_2d))
                if not np.isfinite(val):
                    continue

                # Unit conversions
                if std_name == 'precip':
                    u = units.lower()
                    if '/s' in u or ('kg' in u and 's' in u):
                        val *= 86400.0   # kg/m²/s → mm/day
                    elif 'mm/hr' in u or 'mm hr' in u:
                        val *= 24.0     # mm/hr → mm/day

                # Physical plausibility gate — reject fill-value leakage
                lo, hi = _PHYS_BOUNDS.get(std_name, (-1e15, 1e15))
                if not (lo <= val <= hi):
                    continue   # treated as missing day for this variable

                row[std_name] = val
    except Exception:
        pass   # silence individual file errors; caller handles missing days

    # Compute derived wind speed at 2 m
    if 'u_wind' in row and 'v_wind' in row:
        ws10 = _wind_speed(row['u_wind'], row['v_wind'])
        row['wind_10m'] = ws10
        row['wind_2m']  = _wind_2m(ws10)

    return row


# Per-variable physical plausibility bounds (domain-mean daily values).
# Values outside these ranges are treated as fill/corrupt and set to NaN.
_PHYS_BOUNDS: dict[str, tuple[float, float]] = {
    'precip':            (0.0,    200.0),   # mm/day   (domain-mean; extremes are ~50)
    'temp':              (240.0,  330.0),   # K        (~-33 to +57 C)
    'shortwave':         (0.0,    500.0),   # W/m²
    'longwave':          (150.0,  550.0),   # W/m²
    'pressure':          (80000., 110000.), # Pa       (sea-level ±30%)
    'specific_humidity': (0.0,    0.040),   # kg/kg
    'u_wind':            (-30.0,  30.0),    # m/s
    'v_wind':            (-30.0,  30.0),    # m/s
    'wind_10m':          (0.0,    30.0),    # m/s
    'wind_2m':           (0.0,    25.0),    # m/s
}



def load_period(
    aorc_dir: str,
    nldas_dir: str,
    start: str,
    end: str,
    aorc_pattern: str = 'aorc_*_south_states.nc',
    nldas_pattern: str = '*_southern.nc',
    verbose: bool = True,
) -> pd.DataFrame:
    """
    Load all daily spatial-mean values for both AORC and NLDAS
    within [start, end].

    Returns a DataFrame indexed by date with columns:
        precip_aorc, temp_aorc, shortwave_aorc, ..., wind_2m_aorc
        precip_nldas, temp_nldas, ..., wind_2m_nldas
    """
    t_start = pd.to_datetime(start)
    t_end   = pd.to_datetime(end)

    # ── AORC files ─────────────────────────────────────────────────────────────
    aorc_files = sorted(glob.glob(os.path.join(aorc_dir, aorc_pattern)))
    aorc_lookup = {}
    for fp in aorc_files:
        d = _date_from_aorc(fp)
        if d and t_start <= d <= t_end:
            aorc_lookup[d] = fp

    # ── NLDAS files ────────────────────────────────────────────────────────────
    nldas_files = sorted(glob.glob(os.path.join(nldas_dir, nldas_pattern)))
    nldas_lookup = {}
    for fp in nldas_files:
        d = _date_from_nldas(fp)
        if d and t_start <= d <= t_end:
            nldas_lookup[d] = fp

    all_dates = sorted(set(aorc_lookup) | set(nldas_lookup))
    if verbose:
        print(f'  loaders: AORC={len(aorc_lookup)} | NLDAS={len(nldas_lookup)} | '
              f'union={len(all_dates)} days', flush=True)

    rows = []
    for date in all_dates:
        row = {'date': date}

        # AORC
        if date in aorc_lookup:
            a = _load_one_nc(aorc_lookup[date], AORC_VARS, is_nldas=False)
            for k, v in a.items():
                row[f'{k}_aorc'] = v

        # NLDAS
        if date in nldas_lookup:
            n = _load_one_nc(nldas_lookup[date], NLDAS_VARS, is_nldas=True)
            for k, v in n.items():
                row[f'{k}_nldas'] = v

        rows.append(row)

    df = pd.DataFrame(rows).set_index('date')
    df.index = pd.to_datetime(df.index)
    return df.sort_index()


def load_spatial_grid(fp: str, var: str, is_nldas: bool = False) -> tuple:
    """
    Load full spatial grid (lats, lons, data_2d) for one variable from one file.
    Returns (lats, lons, data) or (None, None, None) on failure.
    """
    var_map  = NLDAS_VARS if is_nldas else AORC_VARS
    raw_name = var_map.get(var, (var, 'mean'))[0]
    try:
        with xr.open_dataset(fp) as ds:
            if raw_name not in ds:
                return None, None, None
            # detect lat/lon dims
            lat_dim = next((c for c in ds.coords if c.lower() in ('latitude','lat','y')), None)
            lon_dim = next((c for c in ds.coords if c.lower() in ('longitude','lon','x')), None)
            lats = ds[lat_dim].values if lat_dim else None
            lons = ds[lon_dim].values if lon_dim else None
            data = ds[raw_name].values.squeeze()
            return lats, lons, data
    except Exception:
        return None, None, None
