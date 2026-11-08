import pandas as pd
import pydaymet
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
bbox=[float(x) for x in lst(p.get('bbox'))]
if len(bbox)!=4: fail('bbox [w,s,e,n] is required')
alias={'precipitation':'prcp','precip':'prcp','pr':'prcp','tmmn':'tmin','tmmx':'tmax'}
variables=[alias.get(v.lower(),v.lower()) for v in lst(p.get('variables'))] or ['prcp','tmin','tmax']
start=str(pd.Timestamp(p['start']).date()); end=str(pd.Timestamp(p['end']).date())
scale=str(p.get('time_scale') or 'daily')
try:
    ds=pydaymet.get_bygeom(tuple(bbox),(start,end),crs=4326,variables=variables,region=str(p.get('region') or 'na'),time_scale=scale)
except Exception as exc:
    if '401' in str(exc) or 'Unauthorized' in str(exc): fail('Daymet (ORNL DAAC THREDDS) needs an Earthdata Login on this machine (~/.netrc for urs.earthdata.nasa.gov); the request was refused with 401')
    raise
if ds is None or not ds.data_vars or ds.sizes.get('time',0)==0: fail('Daymet returned no data for the bbox and period')
for v in ds.data_vars: ds[v].attrs.pop('_ChunkSizes',None)
ds.attrs['source']='Daymet V4 (ORNL DAAC) via pydaymet.get_bygeom'
path=out('daymet_'+'_'.join(variables)+'.nc'); ds.to_netcdf(path)
t=pd.to_datetime(ds['time'].values)
complete({'output_file':str(path),'product':'daymet','time_scale':scale,'rows':int(ds.sizes['time']),'shape':{k:int(v) for k,v in ds.sizes.items()},'variables':list(ds.data_vars),'units':{v:ds[v].attrs.get('units') for v in ds.data_vars},'start':str(t.min().date()),'end':str(t.max().date()),'requested_start':start,'requested_end':end,'bbox':bbox,'crs':'Daymet Lambert conformal conic, 1 km','source':ds.attrs['source']})
