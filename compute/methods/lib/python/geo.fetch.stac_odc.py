import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import json
import geopandas as gpd
import numpy as np
import odc.stac
import planetary_computer
import pystac_client
from odc.geo.geom import Geometry
from shapely.geometry import box, mapping, shape
p=inputs()
catalog=p.get('catalog') or 'https://planetarycomputer.microsoft.com/api/stac/v1'
collection=p.get('collection') or fail('fetch.geo.stac needs a collection')
assets=p.get('assets'); assets=[a.strip() for a in assets.split(',')] if isinstance(assets,str) else assets
dt=p.get('datetime') or (f"{p['start']}/{p['end']}" if p.get('start') and p.get('end') else None)
if not dt: fail('fetch.geo.stac needs datetime or start and end')
query=p.get('query'); query=json.loads(query) if isinstance(query,str) else query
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
elif p.get('bbox') is not None:
    b=p['bbox']; area=box(*[float(x) for x in (b.split(',') if isinstance(b,str) else b)])
else:
    fail('fetch.geo.stac needs bbox or geometry')
modifier=planetary_computer.sign_inplace if 'planetarycomputer' in catalog else None
search=pystac_client.Client.open(catalog,modifier=modifier).search(collections=[collection],bbox=list(area.bounds),datetime=dt,query=query)
items=list(search.items())
if not items: fail(f'No {collection} items in {catalog} for the area and {dt}')
kw={'bands':assets,'geopolygon':Geometry(mapping(area),'EPSG:4326'),'groupby':'solar_day','chunks':{}}
if p.get('crs'): kw['crs']=p['crs']
if p.get('resolution'): kw['resolution']=float(p['resolution'])
proj=lambda i: any(k.startswith('proj:') for k in list(i.properties)+[k for a in i.assets.values() for k in a.extra_fields])
if 'crs' not in kw and not proj(items[0]):
    # Items without projection metadata (e.g. MODIS sinusoidal): use the native grid from the asset header.
    import rasterio
    if not assets: fail(f'{collection} items carry no projection metadata; give assets, or crs and resolution')
    with rasterio.open(items[0].assets[assets[0]].href) as r: kw['crs']=r.crs.to_wkt(); kw.setdefault('resolution',abs(r.res[0]))
ds=odc.stac.load(items,**kw).compute()
if ds.sizes.get('time',0)==0: fail(f'No {collection} data loaded for {dt}')
for v in ds.data_vars:
    nd=ds[v].attrs.pop('nodata',None)
    if nd is not None: ds[v].encoding['_FillValue']=nd; ds[v].attrs['nodata_code']=nd
times=ds['time'].values
path=out(f"stac_{collection}.nc"); ds.to_netcdf(path)
complete({'output_file':str(path),'rows':int(ds.sizes['time']),'shape':[int(ds.sizes[d]) for d in ds.dims],'dims':list(ds.dims),
 'variables':list(ds.data_vars),'items':len(items),'start':str(np.datetime_as_string(times.min(),'D')),'end':str(np.datetime_as_string(times.max(),'D')),
 'requested_start':dt.split('/')[0],'requested_end':dt.split('/')[-1],'crs':f'EPSG:{ds.odc.crs.epsg}' if ds.odc.crs.epsg else ds.odc.crs.proj.to_proj4(),'bbox':[float(x) for x in area.bounds],'collection':collection,'catalog':catalog,
 'units':'source units (raw asset values; nodata codes kept as _FillValue)','source':f'STAC {catalog} via odc.stac.load'})
