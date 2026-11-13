# HydroClaw library script: urban.flowpath.d8_distance (capability urban.flowpath.longest).
# Longest flow path per basin from a projected DEM with pysheds: fill pits and depressions, resolve
# flats, D8 flow directions and accumulation; the outlet is the cell of largest accumulation inside the
# basin polygon; the D8 flow distance to that outlet is computed with metric edge weights (cell size,
# times sqrt(2) on diagonals); the longest flow path is the largest distance inside the basin, its slope
# the elevation drop from that cell to the outlet over the length. The mean land slope of the basin
# (percent, from the DEM gradient) is reported for the NRCS lag equation.
import math
import numpy as np
if not hasattr(np, "in1d"):
    np.in1d = np.isin  # pysheds 0.5 calls np.in1d, removed in numpy 2.4; isin is its replacement
import geopandas as gpd
import pandas as pd
from rasterio.features import geometry_mask
from pysheds.grid import Grid
from pysheds.sview import Raster

p = inputs()
dem_path, basins_path = p.get('path'), p.get('basins')
if not dem_path or not basins_path:
    fail("urban.flowpath.longest needs the DEM 'path' and the basin polygons 'basins'")
grid = Grid.from_raster(dem_path)
dem = grid.read_raster(dem_path)
if grid.crs.is_geographic:
    fail('the DEM is in geographic coordinates; reproject it to a metric CRS first (geo.reproject.raster)')
aff = dem.affine
dx, dy = abs(aff.a), abs(aff.e)
raw = np.asarray(dem, dtype=float)
nod = dem.nodata
valid = np.isfinite(raw) & ((raw != nod) if nod is not None and np.isfinite(nod) else True)
filled = grid.fill_pits(dem)
flooded = grid.fill_depressions(filled)
inflated = grid.resolve_flats(flooded)
dirmap = (64, 128, 1, 2, 4, 8, 16, 32)
fdir = grid.flowdir(inflated, dirmap=dirmap)
acc = grid.accumulation(fdir, dirmap=dirmap)
f = np.asarray(fdir)
w = np.where(np.isin(f, (64, 4)), dy, np.where(np.isin(f, (1, 16)), dx, math.hypot(dx, dy)))
weights = Raster(w.astype(float), viewfinder=dem.viewfinder)
gy, gx = np.gradient(np.where(valid, raw, np.nan), dy, dx)
slope_pct = 100 * np.hypot(gx, gy)
zones = gpd.read_file(basins_path)
if zones.crs is None:
    zones = zones.set_crs(4326)
zones = zones.to_crs(grid.crs.srs if hasattr(grid.crs, 'srs') else grid.crs.to_wkt())
idcol = p.get('id_column') if p.get('id_column') in zones.columns else next((c for c in ('site', 'identifier', 'id', 'name') if c in zones.columns), None)
rows = []
for k, z in zones.iterrows():
    inside = geometry_mask([z.geometry], out_shape=raw.shape, transform=aff, invert=True) & valid
    if inside.sum() < 10:
        fail(f'basin {k} covers fewer than 10 DEM cells')
    a = np.where(inside, np.asarray(acc, dtype=float), -1)
    r0, c0 = np.unravel_index(np.argmax(a), a.shape)
    dist = np.asarray(grid.distance_to_outlet(x=c0, y=r0, fdir=fdir, dirmap=dirmap, weights=weights, xytype='index'), dtype=float)
    dist = np.where(inside & np.isfinite(dist), dist, np.nan)
    r1, c1 = np.unravel_index(np.nanargmax(dist), dist.shape)
    L = float(dist[r1, c1])
    drop = float(raw[r1, c1] - raw[r0, c0])
    rows.append({'site': str(z[idcol]) if idcol else str(k), 'flow_path_length': L, 'flow_path_slope': drop / L if L > 0 else np.nan,
                 'watershed_slope_pct': float(np.nanmean(slope_pct[inside])), 'area_km2': float(inside.sum() * dx * dy / 1e6),
                 'outlet_x': float(aff.c + (c0 + 0.5) * aff.a), 'outlet_y': float(aff.f + (r0 + 0.5) * aff.e),
                 'source_x': float(aff.c + (c1 + 0.5) * aff.a), 'source_y': float(aff.f + (r1 + 0.5) * aff.e)})
res = pd.DataFrame(rows)
path = out('flow_path.csv')
res.to_csv(path, index=False)
rec = {'output_file': path, 'rows': len(res), 'crs': str(grid.crs.srs if hasattr(grid.crs, 'srs') else grid.crs), 'cell_m': [dx, dy]}
if len(res) == 1:
    rec.update({k: float(res[k].iloc[0]) for k in ('flow_path_length', 'flow_path_slope', 'watershed_slope_pct', 'area_km2')})
complete(rec)
