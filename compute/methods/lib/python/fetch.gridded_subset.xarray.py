import numpy as np, pandas as pd, xarray as xr
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
bbox=[float(x) for x in lst(p.get('bbox'))]
if len(bbox)!=4: fail('bbox [w,s,e,n] is required')
product=str(p.get('product') or '').lower(); scale=str(p.get('time_scale') or ('monthly' if product=='ersstv5' else 'daily'))
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])
# OPeNDAP endpoints: NOAA PSL THREDDS (ERSSTv5) and the IRI Data Library (CHIRPS v2.0).
src={'ersstv5':('https://psl.noaa.gov/thredds/dodsC/Datasets/noaa.ersst.v5/sst.mnmean.nc','sst','lon','lat','time'),
     'chirps':(('https://iridl.ldeo.columbia.edu/SOURCES/.UCSB/.CHIRPS/.v2p0/.monthly/.global/.precipitation/dods','precipitation') if scale=='monthly' else ('https://iridl.ldeo.columbia.edu/SOURCES/.UCSB/.CHIRPS/.v2p0/.daily-improved/.global/.0p05/.prcp/dods','prcp'))+('X','Y','T')}
if product not in src: fail(f'product {product} has no OPeNDAP endpoint in this script (ersstv5, chirps); other products use their own implementation')
url,var,xn,yn,tn=src[product]
ds=xr.open_dataset(url,decode_times=(product=='ersstv5'))
x=ds[xn].values; w,s,e,n=bbox
if x.max()>180: w,e=w%360,e%360
xi=np.where((x>=w)&(x<=e))[0] if w<=e else np.where((x>=w)|(x<=e))[0]
y=ds[yn].values; yi=np.where((y>=s)&(y<=n))[0]
if product=='chirps':
    t=ds[tn].values
    times=pd.to_datetime(t-2440587.5,unit='D').normalize() if 'julian' in ds[tn].attrs.get('units','') else pd.to_datetime([f'{1960+int(m)//12}-{int(m)%12+1:02d}-01' for m in t])
else: times=pd.to_datetime(ds[tn].values)
ti=np.where((times>=start)&(times<=end))[0]
if not len(xi) or not len(yi): fail(f'bbox {bbox} has no {product} grid cells')
if not len(ti): fail(f'{product} has no time steps in {start.date()} to {end.date()} (record {times.min().date()} to {times.max().date()})')
sub=ds[[var]].isel({xn:xi,yn:yi,tn:ti}).load()
sub=sub.assign_coords({tn:times[ti]}).rename({xn:'lon',yn:'lat',tn:'time'}) if product=='chirps' else sub
if product=='ersstv5': sub=sub.assign_coords(lon=((sub.lon+180)%360)-180)
sub=sub.sortby('lat').sortby('lon')
v=sub[var]; v.attrs.pop('_ChunkSizes',None)
units=v.attrs.get('units')
if units=='mm/day': v.attrs['units']='mm d-1'
if units=='mm/month': v.attrs['units']='mm month-1'
for k in [k for k in v.attrs if not isinstance(v.attrs[k],(str,int,float,np.number,np.ndarray))]: v.attrs.pop(k)
sub['lat'].attrs.update(standard_name='latitude',units='degrees_north'); sub['lon'].attrs.update(standard_name='longitude',units='degrees_east')
sub.attrs={'Conventions':'CF-1.8','source':f'{product} via OPeNDAP {url}','title':product}
if int(v.notnull().sum())==0: fail(f'{product} cells in the bbox are all missing for the period (e.g. land for an ocean product)')
path=out(f'{product}_{var}.nc'); sub.to_netcdf(path)
complete({'output_file':str(path),'product':product,'time_scale':scale,'variable':var,'rows':int(sub.sizes['time']),'shape':{k:int(s_) for k,s_ in sub.sizes.items()},'units':v.attrs.get('units'),'start':str(pd.Timestamp(sub.time.values[0]).date()),'end':str(pd.Timestamp(sub.time.values[-1]).date()),'requested_start':str(start.date()),'requested_end':str(end.date()),'bbox':bbox,'missing_cells_fraction':round(float(v.isnull().mean()),4),'source':sub.attrs['source']})
