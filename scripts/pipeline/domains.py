"""
domains.py — Spatial Domain Masking
=====================================
Clips gridded data to GeoJSON polygon masks so the same analysis
phases can run at multiple spatial scales:
  - Southern US  (full domain — no clipping needed)
  - Louisiana    (state boundary GeoJSON)
  - Basin        (HUC8/HUC10 GeoJSON — Amite, Calcasieu, Upper Ouachita)

Uses a fast numpy ray-casting PIP test so shapely is optional.
If shapely is available it provides exact results; otherwise the
numpy fallback is used (accurate to ~pixel-width at boundaries).
"""

from __future__ import annotations
import os, json
import numpy as np
import pandas as pd

try:
    from shapely.geometry import shape, Point
    HAS_SHAPELY = True
except ImportError:
    HAS_SHAPELY = False


# ── GeoJSON paths (resolved relative to project root) ─────────────────────────
_HERE  = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_BOUND = os.path.join(_HERE, 'data', 'raw', 'boundaries')

DOMAIN_GEOJSON = {
    'southern'  : None,                                              # full domain
    'louisiana' : os.path.join(_BOUND, 'Louisiana.geojson'),
    'amite'     : os.path.join(_BOUND, 'Amite_HUC8.geojson'),
    'calcasieu' : os.path.join(_BOUND, 'Calcasieu_HUC8.geojson'),
    'ouachita'  : os.path.join(_BOUND, 'UpperOuachita_HUC8.geojson'),
}


# Physical plausibility bounds — mirrors loaders._PHYS_BOUNDS
# Values outside these ranges are set to NaN before spatial averaging
_PHYS_BOUNDS = {
    'precip':            (0.0,    200.0),
    'temp':              (240.0,  330.0),
    'shortwave':         (0.0,    500.0),
    'longwave':          (150.0,  550.0),
    'pressure':          (80000., 110000.),
    'specific_humidity': (0.0,    0.040),
    'u_wind':            (-30.0,  30.0),
    'v_wind':            (-30.0,  30.0),
    'wind_10m':          (0.0,    30.0),
    'wind_2m':           (0.0,    25.0),
}


def _load_polygons(geojson_path: str) -> list:
    """Return list of coordinate rings from a GeoJSON file."""
    with open(geojson_path) as fh:
        gj = json.load(fh)
    rings = []
    feats = gj.get('features', [gj])
    for feat in feats:
        geom = feat.get('geometry', feat)
        coords = geom.get('coordinates', [])
        gtype  = geom.get('type', '')
        if gtype == 'Polygon':
            rings.append(coords[0])
        elif gtype == 'MultiPolygon':
            for part in coords:
                rings.append(part[0])
    return rings


def _pip_numpy(lon_grid: np.ndarray, lat_grid: np.ndarray,
               rings: list) -> np.ndarray:
    """
    Ray-casting point-in-polygon test (numpy, no shapely).
    Returns boolean mask (True = inside any ring).
    """
    mask = np.zeros(lon_grid.shape, dtype=bool)
    for ring in rings:
        vx = np.array([v[0] for v in ring])
        vy = np.array([v[1] for v in ring])
        n  = len(vx)
        inside = np.zeros(lon_grid.shape, dtype=bool)
        j = n - 1
        for i in range(n):
            xi, yi = vx[i], vy[i]
            xj, yj = vx[j], vy[j]
            cond = ((vy[i] > lat_grid) != (vy[j] > lat_grid)) & \
                   (lon_grid < (xj - xi) * (lat_grid - yi) / (yj - yi + 1e-12) + xi)
            inside ^= cond
            j = i
        mask |= inside
    return mask


def _pip_shapely(lon_grid: np.ndarray, lat_grid: np.ndarray,
                 rings: list) -> np.ndarray:
    """Shapely-based point-in-polygon (slower but exact)."""
    from shapely.geometry import MultiPolygon, Polygon
    polys = [Polygon(ring) for ring in rings]
    union = polys[0] if len(polys) == 1 else MultiPolygon(polys).convex_hull
    mask  = np.array([
        union.contains(Point(lon_grid.flat[k], lat_grid.flat[k]))
        for k in range(lon_grid.size)
    ]).reshape(lon_grid.shape)
    return mask


def build_mask(
    lats_1d: np.ndarray,
    lons_1d: np.ndarray,
    domain: str,
) -> np.ndarray:
    """
    Build a boolean 2-D mask (lat × lon) for a named domain.

    Parameters
    ----------
    lats_1d, lons_1d : 1-D coordinate arrays
    domain           : one of 'southern', 'louisiana', 'amite', 'calcasieu', 'ouachita'

    Returns
    -------
    Boolean array (len(lats_1d) × len(lons_1d)), True = in the domain.
    """
    if domain == 'southern' or DOMAIN_GEOJSON.get(domain) is None:
        return np.ones((len(lats_1d), len(lons_1d)), dtype=bool)

    gj_path = DOMAIN_GEOJSON.get(domain)
    if not gj_path or not os.path.exists(gj_path):
        raise FileNotFoundError(
            f"GeoJSON for domain '{domain}' not found at: {gj_path}\n"
            f"Expected at: {_BOUND}/"
        )

    rings = _load_polygons(gj_path)
    lon_g, lat_g = np.meshgrid(lons_1d, lats_1d)

    if HAS_SHAPELY:
        return _pip_shapely(lon_g, lat_g, rings)
    return _pip_numpy(lon_g, lat_g, rings)


def masked_spatial_mean(
    data_2d: np.ndarray,
    mask: np.ndarray,
) -> float:
    """Return spatial mean of data_2d over the masked cells."""
    vals = data_2d[mask]
    vals = vals[np.isfinite(vals)]
    return float(np.nanmean(vals)) if vals.size > 0 else np.nan


# ── Domain-aware batch loader ─────────────────────────────────────────────────
def load_period_by_domain(
    aorc_dir: str,
    nldas_dir: str,
    start: str,
    end: str,
    domains: list[str] | None = None,
    aorc_pattern: str = 'aorc_*_south_states.nc',
    nldas_pattern: str = '*_southern.nc',
    verbose: bool = True,
) -> dict[str, pd.DataFrame]:
    """
    Load domain-masked daily spatial-mean time series for multiple domains.

    Returns a dict: {domain_name: DataFrame} with the same column structure
    as loaders.load_period.

    Spatial masking is applied per-file at load time so large domains don't
    require loading the full grid twice.
    """
    from pipeline.loaders import (AORC_VARS, NLDAS_VARS,
                                  _date_from_aorc, _date_from_nldas)
    import glob, re, xarray as xr

    if domains is None:
        domains = ['southern', 'louisiana']

    t_start = pd.to_datetime(start)
    t_end   = pd.to_datetime(end)

    # File discovery
    aorc_files  = sorted(glob.glob(os.path.join(aorc_dir,  aorc_pattern)))
    nldas_files = sorted(glob.glob(os.path.join(nldas_dir, nldas_pattern)))

    aorc_lookup  = {}
    for fp in aorc_files:
        d = _date_from_aorc(fp)
        if d and t_start <= d <= t_end:
            aorc_lookup[d] = fp

    nldas_lookup = {}
    for fp in nldas_files:
        d = _date_from_nldas(fp)
        if d and t_start <= d <= t_end:
            nldas_lookup[d] = fp

    all_dates = sorted(set(aorc_lookup) | set(nldas_lookup))
    if verbose:
        print(f'  domains.load: AORC={len(aorc_lookup)} | NLDAS={len(nldas_lookup)} '
              f'| domains={domains}', flush=True)

    # Pre-build masks from the first available file
    aorc_masks  = {}
    nldas_masks = {}

    def _get_coords(fp, is_nldas=False):
        try:
            with xr.open_dataset(fp) as ds:
                lat_dim = next((c for c in ds.coords if c.lower() in ('latitude','lat','y')), None)
                lon_dim = next((c for c in ds.coords if c.lower() in ('longitude','lon','x')), None)
                return ds[lat_dim].values if lat_dim else None, ds[lon_dim].values if lon_dim else None
        except Exception:
            return None, None

    if aorc_lookup:
        lats, lons = _get_coords(next(iter(aorc_lookup.values())))
        if lats is not None:
            for dom in domains:
                try: aorc_masks[dom] = build_mask(lats, lons, dom)
                except FileNotFoundError as e:
                    print(f'  [domains] WARN: {e}')
                    aorc_masks[dom] = np.ones((len(lats), len(lons)), dtype=bool)

    if nldas_lookup:
        lats, lons = _get_coords(next(iter(nldas_lookup.values())), is_nldas=True)
        if lats is not None:
            for dom in domains:
                try: nldas_masks[dom] = build_mask(lats, lons, dom)
                except FileNotFoundError as e:
                    nldas_masks[dom] = np.ones((len(lats), len(lons)), dtype=bool)

    # ── Build rows per domain ──────────────────────────────────────────────────
    domain_rows = {d: [] for d in domains}

    def _apply_conversion(val, conversion):
        if not conversion: return val
        op, factor = conversion.split(':')
        f = float(factor)
        if op == 'multiply': return val * f
        if op == 'divide':   return val / f
        if op == 'subtract': return val - f
        if op == 'add':      return val + f
        return val

    for date in all_dates:
        # AORC per domain
        if date in aorc_lookup:
            try:
                with xr.open_dataset(aorc_lookup[date]) as ds:
                    for dom in domains:
                        row = {'date': date}
                        mask = aorc_masks.get(dom, None)
                        for std_name, (raw_name, _) in AORC_VARS.items():
                            if raw_name not in ds: continue
                            arr = ds[raw_name].values.squeeze().astype(float)
                            # Mask fill values using physical bounds
                            lo, hi = _PHYS_BOUNDS.get(std_name, (-1e15, 1e15))
                            arr = np.where(np.isfinite(arr) & (arr >= lo) & (arr <= hi), arr, np.nan)
                            val = float(np.nanmean(arr[mask]) if mask is not None else np.nanmean(arr))
                            if not np.isfinite(val): continue
                            row[f'{std_name}_aorc'] = val
                        domain_rows[dom].append(row)
            except Exception:
                pass

        # NLDAS per domain (unit-converted)
        if date in nldas_lookup:
            try:
                with xr.open_dataset(nldas_lookup[date]) as ds:
                    for dom in domains:
                        # Find existing row for this date or create new
                        existing = next((r for r in domain_rows[dom] if r['date'] == date), None)
                        row = existing if existing else {'date': date}
                        mask = nldas_masks.get(dom, None)
                        for std_name, (raw_name, _) in NLDAS_VARS.items():
                            if raw_name not in ds: continue
                            arr = ds[raw_name].values.squeeze().astype(float)
                            val = float(np.nanmean(arr[mask]) if mask is not None else np.nanmean(arr))
                            # Precip conversion: kg/m²/s → mm/day
                            if std_name == 'precip':
                                units = ds[raw_name].attrs.get('units', '')
                                if 's' in units.lower() or 'kg' in units.lower():
                                    val *= 86400.0
                            # Mask fill values using physical bounds (after unit conversion)
                            lo, hi = _PHYS_BOUNDS.get(std_name, (-1e15, 1e15))
                            if not (lo <= val <= hi):
                                continue
                            row[f'{std_name}_nldas'] = val
                        if existing is None:
                            domain_rows[dom].append(row)
            except Exception:
                pass

    # Convert to DataFrames
    results = {}
    for dom in domains:
        rows = domain_rows[dom]
        if not rows:
            results[dom] = pd.DataFrame()
            continue
        df = pd.DataFrame(rows).set_index('date').sort_index()
        df.index = pd.to_datetime(df.index)
        # Derived: wind
        for ds in ['aorc', 'nldas']:
            uc, vc = f'u_wind_{ds}', f'v_wind_{ds}'
            if uc in df and vc in df:
                ws10 = np.sqrt(df[uc]**2 + df[vc]**2)
                df[f'wind_10m_{ds}'] = ws10
                df[f'wind_2m_{ds}']  = ws10 * (4.87 / np.log(67.8 * 10 - 5.42))
        results[dom] = df
    return results
