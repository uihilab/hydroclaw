import pandas as pd
import argopy
p=inputs()
mode=p.get('mode','standard'); pres_max=float(p.get('pres_max',2000))
bbox=p.get('bbox'); bbox=[float(v) for v in (bbox.split(',') if isinstance(bbox,str) else bbox)] if bbox else None
f=argopy.DataFetcher(mode=mode)
try:
    if p.get('float'):
        wmo=[int(v) for v in str(p['float']).split(',')]
        ds=f.float(wmo).to_xarray()
    elif bbox and p.get('start') and p.get('end'):
        w,s,e,n=bbox
        ds=f.region([w,e,s,n,0,pres_max,str(pd.Timestamp(p['start']).date()),str((pd.Timestamp(p['end'])+pd.Timedelta(days=1)).date())]).to_xarray()
    else: fail('Give either float (WMO number) or bbox with start and end')
except Exception as exc: fail('Argo fetch returned no profiles: '+str(exc)[:300])
d=ds.to_dataframe().reset_index()
keep=[c for c in ['TIME','PLATFORM_NUMBER','CYCLE_NUMBER','DIRECTION','LATITUDE','LONGITUDE','PRES','TEMP','PSAL','PRES_QC','TEMP_QC','PSAL_QC','POSITION_QC','DATA_MODE'] if c in d.columns]
d=d[keep].rename(columns={'TIME':'date'})
if p.get('float') and p.get('start'): d=d[d['date']>=pd.Timestamp(p['start'])]
if p.get('float') and p.get('end'): d=d[d['date']<pd.Timestamp(p['end'])+pd.Timedelta(days=1)]
if p.get('float'): d=d[d['PRES']<=pres_max]
if d.empty: fail('No Argo measurements in the requested selection')
d=d.sort_values(['PLATFORM_NUMBER','CYCLE_NUMBER','PRES']); d.columns=[c.lower() for c in d.columns]
path=out('argo_profiles.csv'); d.to_csv(path,index=False)
complete({'output_file':str(path),'rows':len(d),'profiles':int(d.groupby(['platform_number','cycle_number']).ngroups),'floats':int(d.platform_number.nunique()),
          'start':str(d.date.min()),'end':str(d.date.max()),'requested_start':p.get('start'),'requested_end':p.get('end'),'bbox':bbox,'mode':mode,'pres_max':pres_max,
          'units':'pres dbar, temp degC (ITS-90), psal PSS-78','source':'Argo GDAC via argopy DataFetcher (src='+str(f._src if hasattr(f,'_src') else 'default')+')'})
