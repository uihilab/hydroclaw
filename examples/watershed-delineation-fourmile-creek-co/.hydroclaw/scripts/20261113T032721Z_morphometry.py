import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import numpy as np
import pandas as pd
import geopandas as gpd
import rasterio
from rasterio import features
from pysheds.grid import Grid
# Basin morphometry (Horton 1945; Strahler 1957; Schumm 1956; Miller 1953) from the basin
# polygon, the D8 pointer, the stream raster and the DEM, on the grid's projected CRS:
#   area A, perimeter P, basin length L (longest dimension: greatest distance between points
#   of the boundary), relief H, relief ratio H/L, form factor A/L^2, circularity 4 pi A / P^2,
#   elongation 2 sqrt(A/pi) / L; Strahler order of the stream cells (pysheds Grid.stream_order);
#   number of streams of order u = order-u cells whose D8 downstream cell is not of order u;
#   stream length along D8 steps; drainage density sum(L)/A, stream frequency sum(N)/A,
#   bifurcation ratio and length ratio as means of N_u/N_u+1 and Lbar_u+1/Lbar_u.
p = inputs()
for k in ('file', 'streams', 'fdir', 'dem'):
    if not p.get(k):
        fail(f"geo.basin.morphometry needs '{k}'")
with rasterio.open(p['fdir']) as src:
    crs, tr, shp = src.crs, src.transform, src.shape
if crs is None or crs.is_geographic:
    fail('morphometry needs grids in a projected CRS in metres')
basin = gpd.read_file(p['file'])
basin = (basin.set_crs(4326) if basin.crs is None else basin).to_crs(crs)
poly = basin.union_all()
inside = features.rasterize([(poly, 1)], out_shape=shp, transform=tr, fill=0, dtype='uint8').astype(bool)
A = poly.area / 1e6
P = poly.length / 1e3
hull = np.asarray(poly.convex_hull.exterior.coords)
L = float(np.max(np.hypot(hull[:, None, 0] - hull[None, :, 0], hull[:, None, 1] - hull[None, :, 1]))) / 1e3
with rasterio.open(p['dem']) as d:
    if d.shape != shp:
        fail('the DEM and the flow-direction grid differ in shape')
    z = d.read(1, masked=True).astype(float).filled(np.nan)
zb = z[inside & np.isfinite(z)]
H = float(zb.max() - zb.min())
dirmap = (64, 128, 1, 2, 4, 8, 16, 32) if p.get('esri_pointer') else (128, 1, 2, 4, 8, 16, 32, 64)
grid = Grid.from_raster(p['fdir'])
fdir = grid.read_raster(p['fdir'])
fdir[~np.isfinite(fdir)] = 0
st = grid.read_raster(p['streams'])
net = (np.nan_to_num(np.asarray(st, dtype=float)) > 0) & inside
mask = grid.view(st) > 0
mask[:] = net
if not hasattr(np, 'in1d'):
    np.in1d = np.isin  # pysheds 0.5 calls np.in1d, removed in numpy 2.4; isin is its replacement
order = np.asarray(grid.stream_order(fdir, mask, dirmap=dirmap)).astype(int)
order[~net] = 0
# D8 steps: row/col offsets and lengths for each pointer value
step = dict(zip(dirmap, [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]))
cs = abs(tr.a)
f = np.asarray(fdir).astype(int)
rows = []
for u in range(1, order.max() + 1):
    rr, cc = np.nonzero(order == u)
    if not len(rr):
        continue
    n, length = 0, 0.0
    for r, c in zip(rr, cc):
        dr, dc = step.get(f[r, c], (0, 0))
        length += cs * (np.sqrt(2) if dr and dc else 1)
        r2, c2 = r + dr, c + dc
        if (dr, dc) == (0, 0) or not (0 <= r2 < shp[0] and 0 <= c2 < shp[1]) or order[r2, c2] != u:
            n += 1
    rows.append({'order': u, 'streams': n, 'length_km': length / 1e3, 'mean_length_km': length / 1e3 / n})
orders = pd.DataFrame(rows)
if orders.empty:
    fail('no stream cells inside the basin')
Lt = float(orders.length_km.sum())
Nt = int(orders.streams.sum())
rb = [a / b for a, b in zip(orders.streams[:-1], orders.streams[1:]) if b]
rl = [b / a for a, b in zip(orders.mean_length_km[:-1], orders.mean_length_km[1:]) if a]
m = {'area_km2': A, 'perimeter_km': P, 'basin_length_km': L, 'relief_m': H, 'relief_ratio': H / 1e3 / L,
     'form_factor': A / L ** 2, 'circularity_ratio': 4 * np.pi * A / P ** 2, 'elongation_ratio': 2 * np.sqrt(A / np.pi) / L,
     'max_strahler_order': int(orders.order.max()), 'stream_count': Nt, 'stream_length_km': Lt,
     'drainage_density_km_per_km2': Lt / A, 'stream_frequency_per_km2': Nt / A,
     'bifurcation_ratio': float(np.mean(rb)) if rb else None, 'length_ratio': float(np.mean(rl)) if rl else None}
path = out('morphometry.csv')
pd.DataFrame([{'parameter': k, 'value': v} for k, v in m.items()]).to_csv(path, index=False)
op = out('stream_orders.csv')
orders.to_csv(op, index=False)
complete({'output_file': str(path), 'orders_file': str(op), **{k: (round(v, 4) if isinstance(v, float) else v) for k, v in m.items()}})
