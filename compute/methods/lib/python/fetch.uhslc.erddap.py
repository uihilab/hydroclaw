import pandas as pd
from erddapy import ERDDAP
p=inputs()
station=str(p['station']).strip(); dataset=p.get('dataset_id')
if not dataset: fail('dataset_id is required: global_hourly_fast (fast delivery) or global_hourly_rqds (research quality)')
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)-pd.Timedelta(seconds=1)
e=ERDDAP(server='https://uhslc.soest.hawaii.edu/erddap',protocol='tabledap',response='csv')
e.dataset_id=dataset
e.variables=['time','sea_level','uhslc_id','station_name','latitude','longitude']
e.constraints={'uhslc_id=':int(station),'time>=':start.strftime('%Y-%m-%dT%H:%M:%SZ'),'time<=':end.strftime('%Y-%m-%dT%H:%M:%SZ')}
try: d=e.to_pandas()
except Exception as exc: fail('UHSLC ERDDAP returned no data for station '+station+' in '+dataset+' and the requested period: '+str(exc)[:300])
if d is None or d.empty: fail('UHSLC ERDDAP returned no rows for station '+station)
d.columns=[c.split(' (')[0] for c in d.columns]
d['time']=pd.to_datetime(d['time'],utc=True).dt.tz_localize(None)
d=d.sort_values('time').drop_duplicates('time')
result=pd.DataFrame({'date':d['time'],'sea_level_m':pd.to_numeric(d['sea_level'],errors='coerce')/1000.0})
if result.sea_level_m.notna().sum()==0: fail('UHSLC sea level is missing for the whole requested period')
path=out('uhslc_'+station+'_'+dataset+'.csv'); result.to_csv(path,index=False)
lon=float(d['longitude'].iloc[0]); lon=lon-360 if lon>180 else lon
complete({'output_file':str(path),'station':station,'name':str(d['station_name'].iloc[0]),'lat':float(d['latitude'].iloc[0]),'lon':lon,'dataset_id':dataset,
          'units':'m (UHSLC station zero)','time_zone':'UTC','rows':len(result),'missing_values':int(result.sea_level_m.isna().sum()),
          'start':str(result.date.iloc[0]),'end':str(result.date.iloc[-1]),'requested_start':p['start'],'requested_end':p['end'],'source':e.get_download_url()})
