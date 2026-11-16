import numpy as np, pandas as pd, xarray as xr
import intake
from range_read import meter, filesystem, zarr_estimate, guard
filesystem('gs'); est_total=0
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
bbox=[float(x) for x in lst(p.get('bbox'))]
if len(bbox)!=4: fail('bbox [w,s,e,n] is required')
variables=lst(p.get('variable_id'))
if not variables: fail('variable_id is required (e.g. pr, tas)')
query={'experiment_id':lst(p.get('experiment_id')) or ['historical','ssp245','ssp585'],'member_id':str(p.get('member_id') or 'r1i1p1f1'),'table_id':str(p.get('table_id') or 'Amon'),'variable_id':variables}
if lst(p.get('source_id')): query['source_id']=lst(p.get('source_id'))
start=str(pd.Timestamp(p['start']).date()); end=str(pd.Timestamp(p['end']).date())
cat=intake.open_esm_datastore('https://storage.googleapis.com/cmip6/pangeo-cmip6.json').search(**query)
if len(cat.df)==0: fail(f'No Pangeo CMIP6 store matches {query}')
dsets=cat.to_dataset_dict(xarray_open_kwargs={'consolidated':True,'use_cftime':True},storage_options={'token':'anon'},progressbar=False)
# One store per model and experiment: native grid (gn) before regridded (gr*)
pick={}
for key,ds in sorted(dsets.items(),key=lambda kv:(kv[1].attrs.get('intake_esm_attrs:grid_label')!='gn')):
    a=ds.attrs; k=(a.get('intake_esm_attrs:source_id'),a.get('intake_esm_attrs:experiment_id'))
    if k not in pick: pick[k]=(key,ds)
w,s,e,n=bbox; outputs=[]; skipped=[]
for (model,exp),(key,ds) in pick.items():
    meta={k.split(':',1)[1]:str(x) for k,x in ds.attrs.items() if k.startswith('intake_esm_attrs:')}
    ds=ds.isel({d:0 for d in ('member_id','dcpp_init_year') if d in ds.dims})
    lon=ds['lon'].values; lat=ds['lat'].values
    if lon.ndim!=1: skipped.append(f'{model} {exp}: curvilinear grid'); continue
    lw,le=w%360,e%360
    xi=np.where((lon>=lw)&(lon<=le))[0] if lw<=le else np.where((lon>=lw)|(lon<=le))[0]
    yi=np.where((lat>=s)&(lat<=n))[0]
    # bbox smaller than one model cell: take the cell nearest the bbox centre
    if not len(xi): xi=np.array([np.abs(((lon-((lw+le)/2))+180)%360-180).argmin()])
    if not len(yi): yi=np.array([np.abs(lat-(s+n)/2).argmin()])
    for v in variables:
        if v not in ds.data_vars: skipped.append(f'{model} {exp}: no {v}'); continue
        sub=ds[[v]].isel(lon=xi,lat=yi).sel(time=slice(start,end))
        if sub.sizes['time']==0: skipped.append(f'{model} {exp} {v}: no time steps in {start}..{end}'); continue
        # Pangeo stores chunk whole grids along time: the bytes read follow the period, not the bbox
        est=zarr_estimate(ds,v,{'lon':xi,'lat':yi,'time':ds.indexes['time'].slice_indexer(start,end)}); est_total+=est
        guard(est_total,p,f'CMIP6 {model} {exp} {v}','a shorter period, fewer models or experiments, or fetch.cmip6.subset')
        sub=sub.load(); sub=sub.assign_coords(lon=((sub.lon+180)%360)-180).sortby('lon')
        u=sub[v].attrs.get('units')
        if v in ('pr','prsn','evspsbl','mrro') and u=='kg m-2 s-1': sub[v]=(sub[v]*86400).assign_attrs(sub[v].attrs,units='mm d-1')
        elif u=='K': sub[v]=(sub[v]-273.15).assign_attrs(sub[v].attrs,units='degC')
        sub=sub.drop_vars([c for c in sub.coords if c not in ('time','lat','lon')]).expand_dims(source_id=[model])
        sub.attrs={'Conventions':'CF-1.8','source':'CMIP6 via Pangeo Google Cloud Zarr (intake-esm)','experiment_id':exp,'member_id':query['member_id'],'table_id':query['table_id'],**{k:meta[k] for k in ('grid_label','version','zstore') if k in meta}}
        path=out(f"cmip6_{query['table_id']}_{v}_{model}_{exp}_{query['member_id']}.nc"); sub.to_netcdf(path)
        t=sub.indexes['time']
        outputs.append({'file':str(path),'source_id':model,'experiment_id':exp,'variable_id':v,'units':sub[v].attrs.get('units'),'time_steps':int(sub.sizes['time']),'start':str(t[0])[:10],'end':str(t[-1])[:10],'shape':{k:int(x) for k,x in sub.sizes.items()},'calendar':getattr(t,'calendar',None),'grid_label':meta.get('grid_label')})
if not outputs: fail('No CMIP6 data in the bbox and period: '+'; '.join(skipped))
complete({'output_file':outputs[0]['file'],'outputs':outputs,'rows':sum(o['time_steps'] for o in outputs),'skipped':skipped,'query':query,'start':min(o['start'] for o in outputs),'end':max(o['end'] for o in outputs),'requested_start':start,'requested_end':end,'bbox':bbox,'source':'Pangeo CMIP6 catalogue https://storage.googleapis.com/cmip6/pangeo-cmip6.json','note':'one file per model, experiment and variable on the grid the model published (gn preferred); stack models along source_id only after regridding',**meter.record(est_total)})
