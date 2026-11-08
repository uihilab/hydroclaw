import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import json
import geopandas as gpd
import numpy as np
import py3dep
from rasterio.enums import Resampling
from shapely.geometry import box, shape
p=inputs()
res=int(float(p.get('resolution') or 30)); crs=p.get('crs') or 'EPSG:5070'
g=p.get('geometry')
if g:
    s=str(g).strip() if not isinstance(g,dict) else json.dumps(g)
    if s.startswith('{'):
        d=json.loads(s); feats=d['features'] if 'features' in d else [d.get('geometry',d)]
        area=gpd.GeoSeries([shape(f.get('geometry',f)) for f in feats],crs=4326)
    else:
        area=gpd.read_file(s).geometry
        if area.crs is None: area=area.set_crs(4326)
    area=area.to_crs(4326).union_all()
else:
    b=p.get('bbox')
    if b is None: fail('fetch.geo.dem needs geometry or bbox')
    b=[float(x) for x in (b.split(',') if isinstance(b,str) else b)]
    area=box(*b)
dem=py3dep.get_dem(area,res,crs=4326)
dem=dem.rio.clip([area],crs=4326,drop=True,all_touched=True)
dem=dem.rio.reproject(crs,resolution=res,resampling=Resampling.bilinear)
dem=dem.where(dem!=dem.rio.nodata) if dem.rio.nodata is not None else dem
valid=int(np.isfinite(dem.values).sum())
if valid==0: fail('3DEP returned no elevation cells for the area')
dem.name='elevation'; dem.attrs.update(units='m',vertical_datum='NAVD88',source='USGS 3DEP')
path=out('dem_3dep.tif'); dem.rio.write_nodata(np.nan,encoded=False,inplace=True); dem.rio.to_raster(path)
complete({'output_file':str(path),'rows':valid,'shape':list(dem.shape),'resolution_m':res,'crs':str(dem.rio.crs),
 'bbox':[float(x) for x in area.bounds],'units':'m above NAVD88','source':'USGS 3DEP via py3dep.get_dem',
 'min_m':float(np.nanmin(dem.values)),'max_m':float(np.nanmax(dem.values))})
