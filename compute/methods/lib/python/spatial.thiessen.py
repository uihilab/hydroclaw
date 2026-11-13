import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import numpy as np
import pandas as pd
import geopandas as gpd
import rioxarray  # noqa: F401  (rio accessor)
import xarray as xr
from scipy.spatial import cKDTree
# Thiessen (Voronoi) interpolation: every cell of a grid over the box takes the value of the
# nearest station (nearest-neighbour assignment is the Voronoi tessellation), on EPSG:5070.
p = inputs()
d = pd.read_csv(p['file'])
col = p.get('value_col') or p.get('column')
if not col or col not in d.columns:
    fail(f"give value_col, one of: {', '.join(map(str, d.columns))}")
lat = next((c for c in d.columns if c.lower() in ('lat', 'latitude', 'dec_lat_va')), None)
lon = next((c for c in d.columns if c.lower() in ('lon', 'longitude', 'dec_long_va')), None)
if (lat is None or lon is None) and p.get('sites'):
    s = pd.read_csv(p['sites'])
    d = d.merge(s[[c for c in s.columns if c in ('site', 'lat', 'lon')]], on='site', how='left', suffixes=('', '_s'))
    lat, lon = 'lat', 'lon'
if lat is None or lon is None:
    fail('the file has no lat/lon columns and no sites table was given')
d = d.dropna(subset=[col, lat, lon])
if len(d) < 3:
    fail(f'{len(d)} stations with values; Thiessen polygons need at least 3')
pts = gpd.GeoSeries(gpd.points_from_xy(d[lon], d[lat]), crs=4326).to_crs(5070)
b = p.get('bbox')
if isinstance(b, dict):
    b = [b[k] for k in ('west', 'south', 'east', 'north')]
elif isinstance(b, str):
    b = b.strip('[] ').split(',')
if b:
    from shapely.geometry import box
    x0, y0, x1, y1 = gpd.GeoSeries([box(*map(float, b))], crs=4326).to_crs(5070).total_bounds
else:
    x0, y0, x1, y1 = pts.total_bounds
res = float(p.get('resolution') or 2000)
xs = np.arange(x0 + res / 2, x1, res)
ys = np.arange(y1 - res / 2, y0, -res)
X, Y = np.meshgrid(xs, ys)
_, idx = cKDTree(np.c_[pts.x, pts.y]).query(np.c_[X.ravel(), Y.ravel()])
vals = d[col].to_numpy(dtype=float)[idx].reshape(X.shape)
g = xr.DataArray(vals, coords={'y': ys, 'x': xs}, dims=('y', 'x'), name=col).rio.write_crs(5070)
path = out(f'{col}_thiessen.tif')
g.rio.to_raster(path)
complete({'output_file': str(path), 'stations': len(d), 'shape': list(vals.shape), 'resolution_m': res, 'crs': 'EPSG:5070',
          'grid_mean': round(float(vals.mean()), 4), 'station_mean': round(float(d[col].mean()), 4), 'function': 'scipy.spatial.cKDTree'})
