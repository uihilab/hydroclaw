import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import json
import geopandas as gpd
import numpy as np
import pygeohydro
from shapely.geometry import box, shape
p=inputs()
res=int(float(p.get('resolution') or 30)); year=int(p.get('year') or 2021); layer=str(p.get('layer') or 'cover').lower()
if layer not in ('cover','impervious','canopy','descriptor'): fail(f'NLCD layer {layer} is not one of cover, impervious, canopy, descriptor')
g=p.get('geometry')
if g:
    s=str(g).strip() if not isinstance(g,dict) else json.dumps(g)
    if s.startswith('{'):
        d=json.loads(s); feats=d['features'] if 'features' in d else [d.get('geometry',d)]
        area=gpd.GeoSeries([shape(f.get('geometry',f)) for f in feats],crs=4326)
    else:
        area=gpd.read_file(s).geometry
        if area.crs is None: area=area.set_crs(4326)
    area=gpd.GeoSeries([area.to_crs(4326).union_all()],crs=4326)
else:
    b=p.get('bbox')
    if b is None: fail('fetch.geo.landcover needs geometry or bbox')
    b=[float(x) for x in (b.split(',') if isinstance(b,str) else b)]
    area=gpd.GeoSeries([box(*b)],crs=4326)
ds=pygeohydro.nlcd_bygeom(area,resolution=res,years={layer:[year]})[0]
da=ds[f'{layer}_{year}']
nodata=da.rio.nodata
vals=da.values; valid=np.isfinite(vals) & ((vals!=nodata) if nodata is not None else True)
if not valid.any(): fail(f'NLCD returned no {layer} cells for {year} in the area')
info={}
if layer=='cover':
    codes,counts=np.unique(vals[valid],return_counts=True)
    info['class_counts']={str(int(c)):int(n) for c,n in zip(codes,counts)}
    units='NLCD class code'
else:
    units='percent' if layer in ('impervious','canopy') else 'NLCD descriptor code'
    info.update(mean=float(np.mean(vals[valid])),max=float(np.max(vals[valid])))
path=out(f'nlcd_{layer}_{year}.tif'); da.rio.to_raster(path)
complete({'output_file':str(path),'rows':int(valid.sum()),'shape':list(da.shape),'layer':layer,'year':year,'resolution_m':res,
 'crs':str(da.rio.crs),'bbox':[float(x) for x in area.total_bounds],'units':units,'nodata':float(nodata) if nodata is not None and np.isfinite(nodata) else None,
 'source':'MRLC NLCD via pygeohydro.nlcd_bygeom',**info})
