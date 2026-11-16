import re
import numpy as np, pandas as pd, xarray as xr
from pyesgf.search import SearchConnection
from range_read import guard
est_total=0
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
bbox=[float(x) for x in lst(p.get('bbox'))]
if len(bbox)!=4: fail('bbox [w,s,e,n] is required')
variables=lst(p.get('variable_id'))
if not variables: fail('variable_id is required (e.g. pr, tas)')
models=lst(p.get('source_id'))
if not models: fail('source_id is required for ESGF (list the models; the cloud catalogue implementation can search all models)')
experiments=lst(p.get('experiment_id')) or ['historical','ssp245','ssp585']
member=str(p.get('member_id') or 'r1i1p1f1'); table=str(p.get('table_id') or 'Amon')
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])
nodes=lst(p.get('index_node')) or ['https://esgf-data.dkrz.de/esg-search','https://esgf.ceda.ac.uk/esg-search']
w,s,e,n=bbox; outputs=[]; skipped=[]; errors=[]
for model in models:
    for exp in experiments:
        for v in variables:
            files=None
            for node in nodes:
                try:
                    ctx=SearchConnection(node,distrib=True).new_context(project='CMIP6',source_id=model,experiment_id=exp,variant_label=member,table_id=table,variable_id=v,latest=True)
                    if ctx.hit_count==0: continue
                    files=[f for r in ctx.search() for f in r.file_context().search()]
                    if files: index_node=node; break
                except Exception as exc: errors.append(f'{node}: {str(exc)[:120]}')
            if not files: skipped.append(f'{model} {exp} {v}: not found on {nodes}'); continue
            # keep one replica per file name and only files whose date range overlaps the period
            byname={}
            for f in files:
                m=re.search(r'_(\d{6,8})-(\d{6,8})\.nc$',f.filename)
                if not m or not f.opendap_url or f.filename in byname: continue
                a=pd.Timestamp(m.group(1)[:6]+'01'); b=pd.Timestamp(m.group(2)[:6]+'01')+pd.offsets.MonthEnd(0)
                if a<=end and b>=start: byname[f.filename]=f.opendap_url.replace('.html','')
            if not byname: skipped.append(f'{model} {exp} {v}: no file covers {start.date()}..{end.date()}'); continue
            parts=[]
            for name,url in sorted(byname.items()):
                ds=xr.open_dataset(url,use_cftime=True)
                lon=ds['lon'].values; lat=ds['lat'].values; lw,le=w%360,e%360
                xi=np.where((lon>=lw)&(lon<=le))[0] if lw<=le else np.where((lon>=lw)|(lon<=le))[0]
                yi=np.where((lat>=s)&(lat<=n))[0]
                # bbox smaller than one model cell: take the cell nearest the bbox centre
                if not len(xi): xi=np.array([np.abs(((lon-((lw+le)/2))+180)%360-180).argmin()])
                if not len(yi): yi=np.array([np.abs(lat-(s+n)/2).argmin()])
                sub=ds[[v]].isel(lon=xi,lat=yi).sel(time=slice(str(start.date()),str(end.date())))
                # OPeNDAP subsets on the server: the transfer is the selection; stop before it passes max_gb
                est_total+=sub[v].size*sub[v].dtype.itemsize
                guard(est_total,p,f'CMIP6 ESGF {model} {exp} {v}','a shorter period, a smaller bbox or fewer models')
                if sub.sizes['time']: parts.append(sub.load())
            if not parts: skipped.append(f'{model} {exp} {v}: no time steps in period'); continue
            sub=xr.concat(parts,'time').sortby('time'); sub=sub.assign_coords(lon=((sub.lon+180)%360)-180).sortby('lon')
            u=sub[v].attrs.get('units')
            if v in ('pr','prsn','evspsbl','mrro') and u=='kg m-2 s-1': sub[v]=(sub[v]*86400).assign_attrs(sub[v].attrs,units='mm d-1')
            elif u=='K': sub[v]=(sub[v]-273.15).assign_attrs(sub[v].attrs,units='degC')
            sub=sub.drop_vars([c for c in sub.coords if c not in ('time','lat','lon')]).expand_dims(source_id=[model])
            sub.attrs={'Conventions':'CF-1.8','source':'CMIP6 via ESGF OPeNDAP (esgf-pyclient search)','index_node':index_node,'experiment_id':exp,'member_id':member,'table_id':table,'files':' '.join(sorted(byname.values()))}
            path=out(f'cmip6_{table}_{v}_{model}_{exp}_{member}.nc'); sub.to_netcdf(path)
            t=sub.indexes['time']
            outputs.append({'file':str(path),'source_id':model,'experiment_id':exp,'variable_id':v,'units':sub[v].attrs.get('units'),'time_steps':int(sub.sizes['time']),'start':str(t[0])[:10],'end':str(t[-1])[:10],'shape':{k:int(x) for k,x in sub.sizes.items()},'calendar':getattr(t,'calendar',None),'files':len(byname)})
if not outputs: fail('No CMIP6 data from ESGF: '+'; '.join(skipped+errors[:3]))
complete({'output_file':outputs[0]['file'],'outputs':outputs,'rows':sum(o['time_steps'] for o in outputs),'skipped':skipped,'start':min(o['start'] for o in outputs),'end':max(o['end'] for o in outputs),'requested_start':str(start.date()),'requested_end':str(end.date()),'bbox':bbox,'source':'ESGF CMIP6 search ('+', '.join(nodes)+') and THREDDS OPeNDAP','note':'one file per model, experiment and variable on the published model grid','bytes_estimated':int(est_total)})
