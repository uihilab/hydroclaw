import pandas as pd
import pygridmet
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
bbox=[float(x) for x in lst(p.get('bbox'))]
if len(bbox)!=4: fail('bbox [w,s,e,n] is required')
alias={'precipitation':'pr','precip':'pr','prcp':'pr','tmin':'tmmn','tmax':'tmmx','srad':'srad','wind':'vs','pet':'pet','rh_min':'rmin','rh_max':'rmax'}
variables=[alias.get(v.lower(),v.lower()) for v in lst(p.get('variables'))] or ['pr','tmmn','tmmx']
start=str(pd.Timestamp(p['start']).date()); end=str(pd.Timestamp(p['end']).date())
ds=pygridmet.get_bygeom(tuple(bbox),(start,end),crs=4326,variables=variables)
if ds is None or not ds.data_vars or ds.sizes.get('time',0)==0: fail('gridMET returned no data for the bbox and period')
for v in list(ds.data_vars):
    ds[v].attrs.pop('_ChunkSizes',None)
    if ds[v].attrs.get('units')=='K':
        ds[v]=(ds[v]-273.15).assign_attrs({**ds[v].attrs,'units':'degC'})
ds.attrs['source']='gridMET (University of Idaho/Climatology Lab) via pygridmet.get_bygeom'
ds.attrs['Conventions']='CF-1.8'
path=out('gridmet_'+'_'.join(variables)+'.nc'); ds.to_netcdf(path)
t=pd.to_datetime(ds['time'].values)
complete({'output_file':str(path),'product':'gridmet','rows':int(ds.sizes['time']),'shape':{k:int(v) for k,v in ds.sizes.items()},'variables':list(ds.data_vars),'units':{v:ds[v].attrs.get('units') for v in ds.data_vars},'start':str(t.min().date()),'end':str(t.max().date()),'requested_start':start,'requested_end':end,'bbox':bbox,'resolution_deg':round(1/24,5),'source':ds.attrs['source']})
