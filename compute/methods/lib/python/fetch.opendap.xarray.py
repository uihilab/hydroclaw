import pandas as pd
import xarray as xr
p=inputs()
url=str(p['url']).strip()
var=p.get('variable'); var=[v.strip() for v in (var.split(',') if isinstance(var,str) else var)] if var else None
bbox=p.get('bbox'); bbox=[float(v) for v in (bbox.split(',') if isinstance(bbox,str) else bbox)] if bbox else None
start=pd.Timestamp(p['start']) if p.get('start') else None; end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)-pd.Timedelta(seconds=1) if p.get('end') else None
if '{year}' in url:
    if start is None or end is None: fail('This URL has one file per {year}: start and end are required')
    urls=[url.replace('{year}',str(y)) for y in range(start.year,end.year+1)]
else: urls=[url]
parts=[]
for u in urls:
    try: ds=xr.open_dataset(u)
    except Exception as exc: fail('Cannot open OPeNDAP dataset '+u+': '+str(exc)[:300])
    if var:
        missing=[v for v in var if v not in ds.data_vars]
        if missing: fail('Variables '+str(missing)+' not in '+u+'; available: '+str(list(ds.data_vars))[:300])
        ds=ds[var]
    names={c.lower():c for c in ds.coords}
    tname=next((names[c] for c in ('time','t') if c in names),None)
    yname=next((names[c] for c in ('lat','latitude','y') if c in names),None); xname=next((names[c] for c in ('lon','longitude','x') if c in names),None)
    if tname and (start is not None or end is not None): ds=ds.sel({tname:slice(start,end)})
    if bbox and yname and xname:
        w,s,e,n=bbox
        if float(ds[xname].max())>180 and w<0: w,e=w%360,e%360
        ds=ds.sel({xname:slice(w,e)})
        ds=ds.sel({yname:slice(s,n) if ds[yname][0]<ds[yname][-1] else slice(n,s)})
    parts.append(ds.load())
ds=xr.concat(parts,dim=tname) if len(parts)>1 else parts[0]
if any(v==0 for v in ds.sizes.values()): fail('Subset is empty: '+str(dict(ds.sizes))+' for the requested bbox/period')
# Server-side reserved attributes (_NCProperties, _ChunkSizes) and remote encodings cannot be written back to NetCDF.
ds.attrs={k:v for k,v in ds.attrs.items() if not k.startswith('_')}
for v in ds.variables:
    ds[v].attrs={k:a for k,a in ds[v].attrs.items() if not k.startswith('_')}; ds[v].encoding={}
ds.attrs['source_url']=url; ds.attrs['history']=(ds.attrs.get('history','')+'\nSubset by HydroClaw fetch.opendap.xarray').strip()
path=out('opendap_subset.nc'); ds.to_netcdf(path)
units={v:ds[v].attrs.get('units') for v in ds.data_vars}
tv=ds[tname].values if tname else None
complete({'output_file':str(path),'variables':list(ds.data_vars),'units':units,'shape':{k:int(v) for k,v in ds.sizes.items()},'rows':int(ds.sizes[tname]) if tname else int(ds[list(ds.data_vars)[0]].size),
          'start':str(pd.Timestamp(tv[0])) if tname else None,'end':str(pd.Timestamp(tv[-1])) if tname else None,'requested_start':p.get('start'),'requested_end':p.get('end'),'bbox':bbox,'source':urls})
