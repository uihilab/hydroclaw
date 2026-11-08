import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import json
import geopandas as gpd
import numpy as np
import pandas as pd
import planetary_computer
import pystac_client
import stackstac
from pyproj import CRS
from shapely.geometry import box, shape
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
kw={'assets':assets,'bounds_latlon':tuple(area.bounds)}
if not p.get('crs') and not any(k in items[0].properties for k in ('proj:epsg','proj:code')):
    fail(f'{collection} items carry no EPSG code; stackstac needs crs (an EPSG code) and resolution for them')
if p.get('crs'): kw['epsg']=CRS.from_user_input(p['crs']).to_epsg()
if p.get('resolution'): kw['resolution']=float(p['resolution'])
da=stackstac.stack([i.to_dict() for i in items],**kw)
# Item dates (datetime, or start_datetime for composites such as MODIS); one mosaic per day (stackstac.mosaic).
t=pd.to_datetime([i.properties.get('datetime') or i.properties.get('start_datetime') for i in items],utc=True).tz_localize(None).floor('D')
da=da.assign_coords(time=t.values).groupby('time').map(stackstac.mosaic).compute()
if da.sizes.get('time',0)==0 or not np.isfinite(da.values).any(): fail(f'No {collection} data loaded for {dt}')
ds=da.to_dataset('band')
ds=ds.drop_vars([c for c in ds.coords if c not in ('time','x','y','spatial_ref','epsg')])
for v in ds.data_vars: ds[v].attrs={k:v2 for k,v2 in ds[v].attrs.items() if isinstance(v2,(str,int,float))}
ds.attrs={'crs':str(da.attrs.get('crs')),'transform':str(da.attrs.get('transform'))}
times=ds['time'].values
path=out(f"stac_{collection}.nc"); ds.to_netcdf(path)
complete({'output_file':str(path),'rows':int(ds.sizes['time']),'shape':[int(ds.sizes[d]) for d in ds.dims],'dims':list(ds.dims),
 'variables':[str(v) for v in ds.data_vars],'items':len(items),'start':str(np.datetime_as_string(times.min(),'D')),'end':str(np.datetime_as_string(times.max(),'D')),
 'requested_start':dt.split('/')[0],'requested_end':dt.split('/')[-1],'crs':str(da.attrs.get('crs')),'bbox':[float(x) for x in area.bounds],
 'collection':collection,'catalog':catalog,'units':'source units (raw asset values; nodata read as NaN)','source':f'STAC {catalog} via stackstac.stack'})
