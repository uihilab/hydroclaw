import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import json
import numpy as np
import pandas as pd
import geopandas as gpd
import rioxarray
from rasterstats import zonal_stats
# Zonal statistics of a grid (GeoTIFF, or NetCDF with a time axis) over polygons with
# rasterstats.zonal_stats; polygons are reprojected to the grid's CRS first. One row per
# polygon (and time step); with one polygon the zone column is left out.
p = inputs()
stats = p.get('stats') or ['mean']
if isinstance(stats, str):
    stats = [s.strip() for s in stats.split(',')]
da = rioxarray.open_rasterio(p['path'], masked=True)
if isinstance(da, list):
    da = da[0]
if hasattr(da, 'data_vars'):
    var = p.get('variable') or list(da.data_vars)[0]
    da = da[var]
var = str(da.name or p.get('variable') or 'value')
if da.rio.crs is None:
    if float(np.nanmax(np.abs(da[da.rio.x_dim].values))) <= 360:
        da = da.rio.write_crs(4326)
    else:
        fail('the grid has no CRS')
z = gpd.read_file(p['zones'])
if z.crs is None:
    z = z.set_crs(4326)
z = z.to_crs(da.rio.crs)
tdim = next((d for d in da.dims if d not in (da.rio.x_dim, da.rio.y_dim)), None)
layers = [(None, da)] if tdim is None or da.sizes[tdim] == 1 else [(da[tdim].values[k], da.isel({tdim: k})) for k in range(da.sizes[tdim])]
aff = da.rio.transform()
rows = []
for t, lay in layers:
    arr = np.asarray(lay.squeeze().values, dtype='float64')
    res = zonal_stats(list(z.geometry), arr, affine=aff, nodata=np.nan, stats=stats)
    for i, r in enumerate(res):
        rows.append({**({'date': pd.Timestamp(t).date().isoformat()} if t is not None and tdim == 'time' else {}),
                     **({'zone': i} if len(z) > 1 else {}), **{(f'{var}_{k}' if len(stats) > 1 else var if var != 'value' else k): v for k, v in r.items()}})
frame = pd.DataFrame(rows)
path = out('zonal_stats.csv')
frame.to_csv(path, index=False)
num = frame.select_dtypes('number')
complete({'output_file': str(path), 'rows': len(frame), 'zones': len(z), 'function': 'rasterstats.zonal_stats',
          **({c: round(float(num[c].mean()), 4) for c in num.columns if c != 'zone'} if len(frame) == 1 else {})})
