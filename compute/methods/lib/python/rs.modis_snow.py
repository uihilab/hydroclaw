# MODIS daily snow grids. MODE (set per library entry):
#   gapfill  geo.gapfill.temporal (Parajka and Bloeschl 2008; Gafurov and Bardossy 2009): cloudy or
#            missing pixels of the first series are filled with the second sensor's same-day value
#            (input 'other', e.g. Aqua for Terra) when given, then with the nearest clear value in
#            time where the gap spans at most max_gap_days (xarray interpolate_na, method nearest).
#   fsc      geo.fsc.salomonson_appel: fractional snow cover = -0.01 + 1.45 NDSI, clipped to 0-1
#            (Salomonson and Appel 2004).
# Inputs: path = NetCDF with NDSI_Snow_Cover (MOD10A1/MYD10A1: NDSI x 100, flags above 100 such as
# cloud 250 are treated as missing) or an 'ndsi' variable (-1 to 1); other (gapfill, optional) =
# the same grid from the second sensor. Writes CF NetCDF with the same grid and time axis.
import numpy as np
import pandas as pd
import xarray as xr

MODE = __MODE__
p = inputs()


def load(key):
    ds = xr.open_dataset(p.get(key) or fail(f"input '{key}' is missing"))
    if 'NDSI_Snow_Cover' in ds:
        v = ds['NDSI_Snow_Cover'].astype(float)
        return ds, 'NDSI_Snow_Cover', v.where(v <= 100) / 100.0
    if 'ndsi' in ds:
        return ds, 'ndsi', ds['ndsi'].astype(float)
    if 'snow_cover_fraction' in ds:
        return ds, 'snow_cover_fraction', ds['snow_cover_fraction'].astype(float)
    fail(f"input '{key}' holds no NDSI_Snow_Cover, ndsi or snow_cover_fraction variable ({list(ds.data_vars)})")


ds, name, a = load('path')
if 'time' not in a.dims:
    fail("the grid has no time axis")
if MODE == 'gapfill':
    before = float(a.isnull().mean())
    sources = {}
    if p.get('other'):
        _, _, b = load('other')
        b = b.reindex_like(a, method='nearest', tolerance=1e-6) if set(b.dims) == set(a.dims) else fail('the two sensors are not on one grid')
        a = a.combine_first(b)
        sources['after_second_sensor'] = float(a.isnull().mean())
    k = int(p.get('max_gap_days') or 2)
    a = a.interpolate_na('time', method='nearest', max_gap=pd.Timedelta(days=k + 1))
    after = float(a.isnull().mean())
    var = 'ndsi' if name in ('NDSI_Snow_Cover', 'ndsi') else name
    outds = xr.Dataset({var: a}, attrs={'gapfill': f'second sensor then nearest clear day within {k} days'})
    if 'spatial_ref' in ds:
        outds['spatial_ref'] = ds['spatial_ref']
        outds[var].attrs['grid_mapping'] = 'spatial_ref'
    path = out('gapfilled.nc')
    outds.to_netcdf(path)
    complete({'output_file': path, 'variable': var, 'missing_before': round(before, 3), **{k2: round(v, 3) for k2, v in sources.items()},
              'missing_after': round(after, 3), 'max_gap_days': k, 'function': 'xarray.DataArray.combine_first, interpolate_na'})
if MODE == 'fsc':
    if name == 'snow_cover_fraction':
        fail('the input is already snow-cover fraction')
    fsc = (-0.01 + 1.45 * a).clip(0, 1)
    fsc.attrs = {'units': '1', 'standard_name': 'surface_snow_area_fraction', 'method': 'FSC = -0.01 + 1.45 NDSI (Salomonson and Appel 2004)'}
    outds = xr.Dataset({'snow_cover_fraction': fsc})
    if 'spatial_ref' in ds:
        outds['spatial_ref'] = ds['spatial_ref']
        outds['snow_cover_fraction'].attrs['grid_mapping'] = 'spatial_ref'
    path = out('snow_cover_fraction.nc')
    outds.to_netcdf(path)
    complete({'output_file': path, 'mean_fsc': round(float(fsc.mean()), 3), 'missing_fraction': round(float(fsc.isnull().mean()), 3),
              'function': 'xarray.DataArray.clip'})
fail(f'unknown mode {MODE}')
