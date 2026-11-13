import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import numpy as np
import pandas as pd
import geopandas as gpd
import rasterio
from rasterio.mask import mask
# Hypsometric curve (relative area above relative height, Strahler 1952) and integral per polygon.
# The integral is computed twice: as the elevation-relief ratio (mean - min)/(max - min) (Pike and
# Wilson 1971) and as the area under the curve; the two agree for a well-sampled DEM.
p = inputs()
z = gpd.read_file(p['zones'])
if z.crs is None:
    z = z.set_crs(4326)
rows, curve = [], []
h = np.linspace(0, 1, 101)
with rasterio.open(p['path']) as src:
    z = z.to_crs(src.crs)
    for i, geom in enumerate(z.geometry):
        a, _ = mask(src, [geom], crop=True, filled=False)
        v = np.ma.compressed(a[0]).astype(float)
        v = v[np.isfinite(v)]
        if v.size < 10:
            fail(f'zone {i} covers {v.size} DEM cells; the DEM does not cover it')
        lo, hi = float(v.min()), float(v.max())
        rel = (v - lo) / (hi - lo)
        ra = np.array([(rel >= t).mean() for t in h])
        integ = float(np.sum((ra[1:] + ra[:-1]) / 2 * np.diff(h)))
        rows.append({'zone': i, 'cells': int(v.size), 'min_m': lo, 'max_m': hi, 'mean_m': float(v.mean()),
                     'hypsometric_integral': (float(v.mean()) - lo) / (hi - lo), 'integral_area_under_curve': integ})
        curve += [{'zone': i, 'relative_height': float(t), 'elevation_m': lo + t * (hi - lo), 'relative_area': float(f)} for t, f in zip(h, ra)]
cp = out('hypsometric_curve.csv')
pd.DataFrame(curve).to_csv(cp, index=False)
sp = out('hypsometric_integral.csv')
pd.DataFrame(rows).to_csv(sp, index=False)
complete({'output_file': str(cp), 'summary_file': str(sp), 'zones': len(rows),
          **{k: round(v, 4) if isinstance(v, float) else v for k, v in rows[0].items() if k != 'zone'}})
