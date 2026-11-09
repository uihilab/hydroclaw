import os, pathlib
import numpy as np, pandas as pd, xarray as xr
import earthaccess
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
short=str(p.get('short_name') or '');
if not short: fail('short_name is required')
bbox=[float(x) for x in lst(p.get('bbox'))]
if not bbox and p.get('lat') not in (None,'') and p.get('lon') not in (None,''): bbox=[float(p['lon']),float(p['lat']),float(p['lon']),float(p['lat'])]
if len(bbox)!=4: fail('bbox [w,s,e,n] (or lat and lon) is required')
start=str(pd.Timestamp(p['start']).date()); end=str(pd.Timestamp(p['end']).date())
home=pathlib.Path.home()
if (home/'.netrc').exists() or (home/'_netrc').exists(): strategy='netrc'
elif os.environ.get('EARTHDATA_USERNAME') and os.environ.get('EARTHDATA_PASSWORD'): strategy='environment'
else: fail('No Earthdata Login credentials on this machine: add "machine urs.earthdata.nasa.gov login <user> password <pass>" to ~/.netrc (or set EARTHDATA_USERNAME/EARTHDATA_PASSWORD)')
auth=earthaccess.login(strategy=strategy)
if not auth or not auth.authenticated: fail(f'Earthdata Login with the stored credentials ({strategy}) was refused')
kw={'short_name':short,'bounding_box':tuple(bbox),'temporal':(start,end)}
if p.get('version'): kw['version']=str(p['version'])
granules=earthaccess.search_data(**kw)
if not granules: fail(f'CMR has no {short} granules for bbox {bbox} and {start}..{end}')
gdir=pathlib.Path(out('granules')); gdir.mkdir(parents=True,exist_ok=True)
files=[pathlib.Path(f) for f in earthaccess.download(granules,str(gdir))]
if not files: fail('earthaccess.download returned no files')
variables=lst(p.get('variables'))
nc=[f for f in files if f.suffix.lower() in ('.nc','.nc4','.h5','.he5')]
parts=[]
for f in nc:
    try: ds=xr.open_dataset(f)
    except Exception: continue
    lon=next((c for c in ('lon','longitude','x') if c in ds.coords or c in ds.dims),None); lat=next((c for c in ('lat','latitude','y') if c in ds.coords or c in ds.dims),None)
    if lon is None or lat is None or ds[lon].ndim!=1: continue
    w,s,e,n=bbox; lo=ds[lon].values
    if lo.max()>180 and w<0: w,e=w%360,e%360
    xi=np.where((lo>=w)&(lo<=e))[0]; la=ds[lat].values; yi=np.where((la>=s)&(la<=n))[0]
    # bbox smaller than a grid cell: the cell nearest the bbox centre
    if not len(xi): xi=np.array([np.abs(lo-(w+e)/2).argmin()])
    if not len(yi): yi=np.array([np.abs(la-(s+n)/2).argmin()])
    keep=[v for v in (variables or list(ds.data_vars)) if v in ds.data_vars and lon in ds[v].dims and lat in ds[v].dims]
    if keep: parts.append(ds[keep].isel({lon:xi,lat:yi}).load())
complete_kw={'short_name':short,'version':p.get('version'),'granules':len(granules),'downloaded_files':[str(f) for f in files],'requested_start':start,'requested_end':end,'bbox':bbox,'source':f'NASA Earthdata (CMR search and download via earthaccess, login strategy {strategy})'}
if parts:
    ds=xr.concat(parts,'time') if all('time' in x.dims for x in parts) and len(parts)>1 else (parts[0] if len(parts)==1 else xr.merge(parts))
    ds=ds.sortby('time') if 'time' in ds.dims else ds
    path=out(f'{short}_subset.nc'); ds.to_netcdf(path)
    t=pd.to_datetime(ds['time'].values) if 'time' in ds.coords else None
    complete({'output_file':str(path),'rows':int(ds.sizes.get('time',1)),'shape':{k:int(v) for k,v in ds.sizes.items()},'variables':list(ds.data_vars),'units':{v:ds[v].attrs.get('units') for v in ds.data_vars},'start':str(t.min().date()) if t is not None else None,'end':str(t.max().date()) if t is not None else None,**complete_kw})
else:
    complete({'output_file':str(files[0]),'rows':len(files),'note':'granules saved as downloaded (format without 1-D lat/lon, e.g. HDF4 sinusoidal tiles); read the science dataset from these files','start':None,'end':None,**complete_kw})
