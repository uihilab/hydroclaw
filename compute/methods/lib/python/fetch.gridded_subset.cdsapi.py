import os, zipfile, pathlib
import pandas as pd, xarray as xr
import cdsapi
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
bbox=[float(x) for x in lst(p.get('bbox'))]
if len(bbox)!=4: fail('bbox [w,s,e,n] is required')
product=str(p.get('product') or 'era5-monthly').lower()
if product!='era5-monthly': fail(f'product {product} is not served by the CDS implementation (era5-monthly)')
if not (pathlib.Path.home()/'.cdsapirc').exists() and not os.environ.get('CDSAPI_KEY'):
    fail('No Copernicus CDS credentials on this machine: create ~/.cdsapirc (url: https://cds.climate.copernicus.eu/api, key: <personal access token>) or set CDSAPI_URL/CDSAPI_KEY, and accept the ERA5 licence on the CDS website')
alias={'tp':'total_precipitation','precipitation':'total_precipitation','precip':'total_precipitation','pr':'total_precipitation','t2m':'2m_temperature','tas':'2m_temperature','temperature':'2m_temperature','e':'evaporation','ro':'runoff','swvl1':'volumetric_soil_water_layer_1','sd':'snow_depth'}
variables=[alias.get(v.lower(),v.lower()) for v in lst(p.get('variables'))] or ['total_precipitation']
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])
months=pd.date_range(start.replace(day=1),end,freq='MS')
if not len(months): fail('No whole month in the requested period')
w,s,e,n=bbox
target=out('era5_monthly_download.nc')
req={'product_type':['monthly_averaged_reanalysis'],'variable':variables,'year':sorted({str(m.year) for m in months}),'month':sorted({f'{m.month:02d}' for m in months}),'time':['00:00'],'area':[n,w,s,e],'data_format':'netcdf','download_format':'unarchived'}
cdsapi.Client().retrieve('reanalysis-era5-single-levels-monthly-means',req,str(target))
if zipfile.is_zipfile(target):
    with zipfile.ZipFile(target) as z: names=[z.extract(m,os.path.dirname(target)) for m in z.namelist() if m.endswith('.nc')]
    ds=xr.merge([xr.open_dataset(f) for f in names])
else: ds=xr.open_dataset(target)
tn='valid_time' if 'valid_time' in ds.dims else 'time'
ds=ds.rename({tn:'time'}) if tn!='time' else ds
ds=ds.drop_vars([c for c in ('number','expver') if c in ds.coords or c in ds.data_vars],errors='ignore')
ds=ds.sel(time=(ds.time>=months[0])&(ds.time<=end))
if ds.sizes.get('time',0)==0: fail('ERA5 returned no months in the requested period')
days=xr.DataArray(pd.to_datetime(ds.time.values).days_in_month,dims='time',coords={'time':ds.time})
units={}
for v in list(ds.data_vars):
    if v in ('tp','e','ro'): ds[v]=(ds[v]*1000*days).assign_attrs(ds[v].attrs,units='mm month-1',note='monthly mean daily rate (m d-1) x 1000 x days in month')
    elif ds[v].attrs.get('units')=='K': ds[v]=(ds[v]-273.15).assign_attrs(ds[v].attrs,units='degC')
    units[v]=ds[v].attrs.get('units')
ds.attrs.update(Conventions='CF-1.8',source='ERA5 monthly averaged reanalysis on single levels, Copernicus Climate Data Store (cdsapi)')
path=out('era5_monthly_'+'_'.join(ds.data_vars)+'.nc'); ds.to_netcdf(path)
t=pd.to_datetime(ds.time.values)
complete({'output_file':str(path),'product':product,'rows':int(ds.sizes['time']),'shape':{k:int(v) for k,v in ds.sizes.items()},'variables':list(ds.data_vars),'units':units,'start':str(t.min().date()),'end':str(t.max().date()),'requested_start':str(start.date()),'requested_end':str(end.date()),'bbox':bbox,'source':ds.attrs['source']})
