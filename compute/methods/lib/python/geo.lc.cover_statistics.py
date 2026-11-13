import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import json
import numpy as np
import pandas as pd
import geopandas as gpd
import rioxarray
import pygeohydro
# NLCD class and category percentages within each polygon (pygeohydro.cover_statistics), plus
# the shares of the class groups the step gives (e.g. NLCD 21-24 as developed), from the same cells.
p = inputs()
da = rioxarray.open_rasterio(p['path'], masked=True).squeeze(drop=True)
z = gpd.read_file(p['zones'])
if z.crs is None:
    z = z.set_crs(4326)
z = z.to_crs(da.rio.crs)
groups = p.get('groups') or {}
if isinstance(groups, str):
    groups = json.loads(groups)
rows, first = [], {}
for i, geom in enumerate(z.geometry):
    c = da.rio.clip([geom], z.crs, drop=True)
    codes = c.values[np.isfinite(c.values)].astype(int)
    if not codes.size:
        fail(f'zone {i} has no land-cover cells')
    # cover_statistics takes NLCD codes with 127 as no data
    st = pygeohydro.cover_statistics(c.fillna(127).astype('uint8'))
    rows += [{'zone': i, 'kind': 'class', 'name': k, 'percent': float(v)} for k, v in st.classes.items()]
    rows += [{'zone': i, 'kind': 'category', 'name': k, 'percent': float(v)} for k, v in st.categories.items()]
    for g, cl in groups.items():
        share = 100 * float(np.isin(codes, [int(x) for x in cl]).sum()) / codes.size
        rows.append({'zone': i, 'kind': 'group', 'name': g, 'percent': share})
        if i == 0:
            first[f'{g}_pct'] = round(share, 3)
    if i == 0:
        first['cells'] = int(codes.size)
        first['class_percent_sum'] = round(float(sum(st.classes.values())), 3)
path = out('land_cover_fractions.csv')
pd.DataFrame(rows).to_csv(path, index=False)
complete({'output_file': str(path), 'zones': len(z), 'function': 'pygeohydro.cover_statistics', **first})
