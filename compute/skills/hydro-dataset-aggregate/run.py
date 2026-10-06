#!/usr/bin/env python3
"""
hydro-dataset-aggregate/run.py
Domain-mean time series from a registered gridded dataset (NetCDF, Zarr) or
a selection from a tabular one (CSV, Parquet), read in place and lazily
(xarray + dask), so archives of hundreds of GB never load into memory.

Gridded: cells inside the domain (bbox or GeoJSON polygon) are averaged with
cos(latitude) area weights; sub-daily data are aggregated to daily with each
variable's `agg` (mean by default, sum for accumulations). Units are
converted with each variable's scale/offset.

Params (SKILL_PARAM_*):
  path        file or folder of the dataset (required)
  format      netcdf | zarr | csv | parquet (required)
  pattern     file glob inside the folder (default *.nc / *.parquet / *.csv)
  variables   JSON {canonical: {var, units?, toUnits?, scale?, offset?, agg?}} (required)
  domain      JSON {id, bbox?: {west,south,east,north}, geometryFile?} (gridded only)
  start, end  YYYY-MM-DD (optional)
  freq        daily (default) | native
  date_col    for tabular data (default date)
  output_name default <dataset>_<domain>_domain_mean
  output_dir  default Data/processed
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
from hydroclaw import emit, fail, complete, _Done  # noqa: E402


def param(key, default=None, as_json=False):
    raw = os.environ.get(f'SKILL_PARAM_{key.upper()}', '')
    if raw == '':
        return default
    if as_json:
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            fail(f"Parameter '{key}' must be JSON")
    return raw


def coord_name(ds, options):
    for c in options:
        if c in ds.coords or c in ds.dims:
            return c
    return None


def polygon_mask(lat, lon, geometry_file):
    from matplotlib.path import Path as MPath
    import numpy as np
    gj = json.loads(Path(geometry_file).read_text(encoding='utf-8'))
    feats = gj.get('features') or [gj]
    rings = []
    for f in feats:
        g = f.get('geometry', f)
        if g['type'] == 'Polygon':
            rings.append(g['coordinates'][0])
        elif g['type'] == 'MultiPolygon':
            rings.extend(p[0] for p in g['coordinates'])
    if not rings:
        fail(f"No polygons in {geometry_file}")
    lon2, lat2 = np.meshgrid(lon, lat)
    pts = np.column_stack([lon2.ravel(), lat2.ravel()])
    inside = np.zeros(pts.shape[0], dtype=bool)
    for r in rings:
        inside |= MPath(r).contains_points(pts)
    return inside.reshape(lat2.shape)


def gridded(path, fmt, pattern, variables, domain, start, end, freq):
    import numpy as np
    import xarray as xr
    p = Path(path)
    if fmt == 'zarr':
        ds = xr.open_zarr(p)
    else:
        files = [p] if p.is_file() else sorted(p.rglob(pattern or '*.nc'))
        if not files:
            fail(f"No files matching {pattern or '*.nc'} under {path}")
        emit(type='progress', message=f'Opening {len(files)} file(s) lazily')
        ds = xr.open_mfdataset([str(f) for f in files], combine='by_coords', chunks={}, parallel=False,
                               data_vars='minimal', coords='minimal', compat='override')
    tname = coord_name(ds, ['time', 'Time', 'valid_time', 'date'])
    if not tname:
        fail(f"No time coordinate found; coordinates are {list(ds.coords)}")
    if start or end:
        ds = ds.sel({tname: slice(start, end)})
    latn = coord_name(ds, ['lat', 'latitude', 'y', 'south_north'])
    lonn = coord_name(ds, ['lon', 'longitude', 'x', 'west_east'])
    if not latn or not lonn:
        fail(f"No lat/lon coordinates found; coordinates are {list(ds.coords)}")
    lon = ds[lonn]
    if float(lon.max()) > 180 and domain and domain.get('bbox') and domain['bbox']['west'] < 0:
        ds = ds.assign_coords({lonn: ((lon + 180) % 360) - 180}).sortby(lonn)
    if domain and domain.get('bbox'):
        b = domain['bbox']
        lat_vals = ds[latn].values
        lat_slice = slice(b['south'], b['north']) if lat_vals[0] < lat_vals[-1] else slice(b['north'], b['south'])
        ds = ds.sel({latn: lat_slice, lonn: slice(b['west'], b['east'])})
        if ds.sizes.get(latn, 0) == 0 or ds.sizes.get(lonn, 0) == 0:
            fail(f"Domain {domain.get('id')} bbox selects no grid cells")
    weights = np.cos(np.deg2rad(ds[latn]))
    mask = None
    if domain and domain.get('geometryFile'):
        mask = polygon_mask(ds[latn].values, ds[lonn].values, domain['geometryFile'])
        if not mask.any():
            fail(f"Domain {domain.get('id')} polygon contains no grid cells")
        mask = xr.DataArray(mask, dims=(latn, lonn), coords={latn: ds[latn], lonn: ds[lonn]})

    out = {}
    for canon, spec in variables.items():
        v = spec.get('var', canon)
        if v not in ds:
            fail(f"Variable '{v}' (for {canon}) not in dataset; available: {list(ds.data_vars)[:30]}")
        da = ds[v]
        if mask is not None:
            da = da.where(mask)
        series = da.weighted(weights.fillna(0)).mean(dim=[latn, lonn])
        series = series * float(spec.get('scale', 1.0)) + float(spec.get('offset', 0.0))
        if freq == 'daily':
            series = series.resample({tname: '1D'})
            series = series.sum() if spec.get('agg') == 'sum' else series.max() if spec.get('agg') == 'max' else series.min() if spec.get('agg') == 'min' else series.mean()
        emit(type='progress', message=f'Computing domain mean of {canon} ({v})')
        out[canon] = series.compute().to_series()
    import pandas as pd
    df = pd.DataFrame(out)
    df.index = pd.to_datetime(df.index).strftime('%Y-%m-%d' if freq == 'daily' else '%Y-%m-%dT%H:%M')
    df.index.name = 'date'
    return df


def tabular(path, fmt, pattern, variables, start, end, date_col):
    import pandas as pd
    p = Path(path)
    files = [p] if p.is_file() else sorted(p.rglob(pattern or ('*.parquet' if fmt == 'parquet' else '*.csv')))
    frames = [pd.read_parquet(f) if fmt == 'parquet' else pd.read_csv(f) for f in files]
    df = pd.concat(frames, ignore_index=True)
    if date_col not in df.columns:
        fail(f"Date column '{date_col}' not in {list(df.columns)[:30]}")
    df[date_col] = pd.to_datetime(df[date_col])
    if start:
        df = df[df[date_col] >= start]
    if end:
        df = df[df[date_col] <= end]
    out = pd.DataFrame({'date': df[date_col].dt.strftime('%Y-%m-%d')})
    for canon, spec in variables.items():
        col = spec.get('var', canon)
        if col not in df.columns:
            fail(f"Column '{col}' (for {canon}) not in {list(df.columns)[:30]}")
        out[canon] = df[col].astype(float) * float(spec.get('scale', 1.0)) + float(spec.get('offset', 0.0))
    return out.groupby('date').mean().sort_index()


def main():
    emit(type='start', message='Dataset aggregation starting')
    path = param('path')
    fmt = (param('format') or '').lower()
    variables = param('variables', None, as_json=True)
    domain = param('domain', None, as_json=True)
    if not path or not Path(path).exists():
        fail(f"Dataset path not found: {path}")
    if fmt not in ('netcdf', 'zarr', 'csv', 'parquet'):
        fail("format must be netcdf, zarr, csv or parquet")
    if not variables:
        fail("variables is required: {canonical: {var, scale?, offset?, agg?}}")
    start, end = param('start'), param('end')
    freq = param('freq', 'daily')
    if fmt in ('netcdf', 'zarr'):
        df = gridded(path, fmt, param('pattern'), variables, domain, start, end, freq)
    else:
        df = tabular(path, fmt, param('pattern'), variables, start, end, param('date_col', 'date'))
    df = df.dropna(how='all')
    if df.empty:
        fail("No data left after selection; check period, domain and variable names")

    out_dir = Path(param('output_dir', 'Data/processed'))
    out_dir.mkdir(parents=True, exist_ok=True)
    name = param('output_name') or f"{Path(path).stem}_{(domain or {}).get('id', 'all')}_domain_mean"
    out_csv = out_dir / f"{name}.csv"
    df.to_csv(out_csv, float_format='%.6g')
    units = {k: v.get('toUnits') or v.get('units') for k, v in variables.items()}
    complete({
        'output_file': str(out_csv),
        'rows': int(len(df)),
        'period': [str(df.index.min()), str(df.index.max())],
        'domain': (domain or {}).get('id'),
        'variables': list(df.columns),
        'metrics': {f'mean_{k}': {'value': round(float(df[k].mean()), 6), 'units': units.get(k)} for k in df.columns},
        'claim_result': {'no_empty_variables': bool(df.notna().any().all()), 'rows': int(len(df))},
    })


if __name__ == '__main__':
    try:
        main()
    except _Done:
        pass
