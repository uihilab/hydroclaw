import pandas as pd
import numpy as np
import json
from urllib.request import urlopen
p=inputs();d=pd.read_csv(p['file'],parse_dates=['date']).sort_values('date')
annual=pd.read_csv(p['annual_max'],parse_dates=['date'])
storms=pd.read_csv(p['other'],parse_dates=['time']).sort_values('time')
meta=json.load(urlopen('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/'+str(p['station'])+'.json',timeout=60))['stations'][0]
lat,lon=float(meta['lat']),float(meta['lng'])
def distance(latitudes,longitudes):
    a=np.radians(latitudes);b=np.radians(longitudes)
    h=np.sin((a-np.radians(lat))/2)**2+np.cos(a)*np.cos(np.radians(lat))*np.sin((b-np.radians(lon))/2)**2
    return 6371.0088*2*np.arcsin(np.sqrt(np.clip(h,0,1)))
storms['distance_km']=distance(storms.lat.to_numpy(),storms.lon.to_numpy())
q=float(p.get('quantile',.95));sx=d.skew_surge_m.quantile(q);qx=d.flow_cfs.quantile(q)
c=d.loc[(d.skew_surge_m>sx)&(d.flow_cfs>qx)].copy()
if len(c):
    c['cluster']=c.date.diff().dt.total_seconds().div(86400).gt(float(p.get('decluster_days',3))).cumsum()
    c=c.loc[c.groupby('cluster').skew_surge_m.idxmax()].copy()
c['kind']='compound'
a=annual[['date','skew_surge_m']].copy();a['date']=a.date.dt.normalize()
a=a.merge(d[['date','flow_cfs']],on='date',how='left');a['kind']='annual_surge_maximum'
events=pd.concat([a,c[['date','skew_surge_m','flow_cfs','kind']]],ignore_index=True).sort_values('date')
radius=float(p.get('radius_km',300));window=pd.Timedelta(days=float(p.get('window_days',2)))
rows=[]
for _,row in events.iterrows():
    candidates=storms.loc[(storms.time>=row.date-window)&(storms.time<=row.date+window)&(storms.distance_km<=radius)].sort_values('time')
    result=row.to_dict()
    if candidates.empty:
        result.update(storm='unattributed',storm_id=None,distance_km=np.nan,max_wind_kt=np.nan,storm_time=pd.NaT)
    else:
        # merge_asof gives a candidate temporal match; all fixes in the stated window
        # are then considered to select the nearest storm track spatially.
        pd.merge_asof(pd.DataFrame({'date':[row.date]}),candidates,left_on='date',right_on='time',direction='nearest',tolerance=window)
        match=candidates.loc[candidates.distance_km.idxmin()]
        result.update(storm=match['name'],storm_id=match.storm_id,distance_km=match.distance_km,max_wind_kt=match.max_wind_kt,storm_time=match.time)
    result['discharge_m3s']=result.get('flow_cfs',np.nan)*.028316846592
    rows.append(result)
result=pd.DataFrame(rows)
path=out('attributed_events.csv');result.to_csv(path,index=False)
complete({'output_file':str(path),'events':len(result),'station':str(p['station']),'surge_threshold_m':sx,'discharge_threshold_m3s':qx*.028316846592,'attribution':'Track fix within 300 km and 2 days; association does not demonstrate causation. Unattributed events are not classified as extratropical without independent evidence.'})