import pandas as pd
import xarray as xr
import copernicusmarine as cm
p=inputs()
# Stored Copernicus Marine credentials (copernicusmarine login) or COPERNICUSMARINE_SERVICE_USERNAME/PASSWORD.
if not cm.login(check_credentials_valid=True):
    fail('No valid Copernicus Marine credentials on this machine: run `copernicusmarine login` (free registration at marine.copernicus.eu) and retry')
dataset=p.get('dataset_id')
if not dataset and p.get('product'):
    prod=cm.describe(product_id=p['product']).products
    ids=[d.dataset_id for pr in prod for d in pr.datasets]
    daily=[i for i in ids if 'P1D' in i]
    dataset=(daily or ids or [None])[0]
    if not dataset: fail('Copernicus Marine product '+str(p['product'])+' lists no datasets')
if not dataset: fail('dataset_id (or product) is required')
var=p.get('variables'); var=[v.strip() for v in (var.split(',') if isinstance(var,str) else var)] if var else None
bbox=p.get('bbox'); bbox=[float(v) for v in (bbox.split(',') if isinstance(bbox,str) else bbox)] if bbox else [None]*4
kw=dict(dataset_id=dataset,variables=var,minimum_longitude=bbox[0],minimum_latitude=bbox[1],maximum_longitude=bbox[2],maximum_latitude=bbox[3],
        start_datetime=p.get('start'),end_datetime=(str(pd.Timestamp(p['end']).date())+'T23:59:59') if p.get('end') else None,
        minimum_depth=p.get('depth_min'),maximum_depth=p.get('depth_max'),output_directory=str(out('')),output_filename='copernicus_marine_'+dataset.replace('/','_')+'.nc',overwrite=True,disable_progress_bar=True)
res=cm.subset(**{k:v for k,v in kw.items() if v is not None})
path=str(res.file_path)
ds=xr.open_dataset(path)
if any(v==0 for v in ds.sizes.values()): fail('Copernicus Marine subset is empty: '+str(dict(ds.sizes)))
t=ds['time'].values if 'time' in ds.coords else None
complete({'output_file':path,'dataset_id':dataset,'variables':list(ds.data_vars),'units':{v:ds[v].attrs.get('units') for v in ds.data_vars},'shape':{k:int(v) for k,v in ds.sizes.items()},
          'rows':int(ds.sizes['time']) if t is not None else None,'start':str(pd.Timestamp(t[0])) if t is not None else None,'end':str(pd.Timestamp(t[-1])) if t is not None else None,
          'requested_start':p.get('start'),'requested_end':p.get('end'),'bbox':bbox,'source':'Copernicus Marine Toolbox subset'})
