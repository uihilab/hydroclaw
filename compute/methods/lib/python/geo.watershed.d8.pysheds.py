import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import json
import numpy as np
if not hasattr(np, "in1d"):
    np.in1d = np.isin  # pysheds 0.5 calls np.in1d, removed in numpy 2.4; isin is its replacement
import geopandas as gpd
import rasterio
from rasterio import features
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import unary_union
from pysheds.grid import Grid
# D8 watershed above one pour point: snap the outlet to the nearest stream cell within the
# snapping distance, label every cell whose D8 path reaches it (pysheds Grid.catchment), polygonize.
p = inputs()
o = p.get('outlet')
if isinstance(o, str):
    o = [x for x in o.strip('[] ').split(',') if x.strip()]
if not o or len(o) != 2:
    fail('outlet must be [lon, lat] of the pour point')
lon, lat = float(o[0]), float(o[1])
with rasterio.open(p['path']) as src:
    crs, tr, shape_ = src.crs, src.transform, src.shape
if crs is None or crs.is_geographic:
    fail('delineate on a flow-direction grid in a projected CRS in metres (snap_distance is in map units)')
x, y = Transformer.from_crs(4326, crs, always_xy=True).transform(lon, lat)
r, c = rasterio.transform.rowcol(tr, x, y)
if not (0 <= r < shape_[0] and 0 <= c < shape_[1]):
    fail(f'the outlet ({lon}, {lat}) lies outside the flow-direction grid')
snap = float(p.get('snap_distance') or 0)
moved = 0.0
if p.get('streams') and snap > 0:
    with rasterio.open(p['streams']) as s:
        st = s.read(1)
        st = (st > 0) & (st != (s.nodata if s.nodata is not None else -1e30))
    rr, cc = np.nonzero(st)
    if len(rr):
        cx, cy = rasterio.transform.xy(tr, rr, cc)
        d = np.hypot(np.asarray(cx) - x, np.asarray(cy) - y)
        i = int(np.argmin(d))
        if d[i] <= snap:
            r, c, moved = int(rr[i]), int(cc[i]), float(d[i])
        else:
            fail(f'no stream cell within {snap} m of the outlet (nearest {d[i]:.0f} m); raise snap_distance or check the outlet')
# Pointer encodings, in pysheds order (N, NE, E, SE, S, SW, W, NW).
dirmap = (64, 128, 1, 2, 4, 8, 16, 32) if p.get('esri_pointer') else (128, 1, 2, 4, 8, 16, 32, 64)
grid = Grid.from_raster(p['path'])
fdir = grid.read_raster(p['path'])
fdir[~np.isfinite(fdir)] = 0
catch = grid.catchment(x=c, y=r, fdir=fdir, dirmap=dirmap, xytype='index')
m = np.asarray(catch).astype(bool)
cells = int(m.sum())
if cells < 2:
    fail('the outlet drains no cells upstream: check the outlet and the flow-direction encoding (esri_pointer)')
polys = [shape(g) for g, v in features.shapes(m.astype('uint8'), mask=m, transform=tr) if v == 1]
poly = unary_union(polys)
g = gpd.GeoDataFrame({'outlet_lon': [lon], 'outlet_lat': [lat]}, geometry=[poly], crs=crs)
area = float(g.area.iloc[0] / 1e6)
ox, oy = rasterio.transform.xy(tr, r, c)
olon, olat = Transformer.from_crs(crs, 4326, always_xy=True).transform(ox, oy)
g['area_km2'] = area
path = out('watershed.geojson')
g.to_crs(4326).to_file(path, driver='GeoJSON')
complete({'output_file': str(path), 'area_km2': round(area, 3), 'cells': cells, 'snapped_outlet': [round(olon, 6), round(olat, 6)],
          'snap_moved_m': round(moved, 1), 'function': 'pysheds.grid.Grid.catchment'})
