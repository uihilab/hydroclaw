import pandas as pd
import numpy as np
from tropycal import tracks
p=inputs()
basin={'atlantic':'north_atlantic','east_pacific':'east_pacific'}.get(p.get('basin','atlantic'))
if basin is None: fail('basin must be atlantic or east_pacific; got '+str(p.get('basin')))
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)
ds=tracks.TrackDataset(basin=basin,source='hurdat',include_btk=False)
rows=[]
for sid,s in ds.data.items():
    t=pd.to_datetime(pd.Series(s['time']))
    keep=((t>=start)&(t<end)).to_numpy()
    if not keep.any(): continue
    for k in np.flatnonzero(keep):
        rows.append([sid,s['name'],t.iloc[k],float(s['lat'][k]),float(s['lon'][k]),float(s['vmax'][k]),float(s['mslp'][k])])
if not rows: fail('No HURDAT2 track points in the requested period for basin '+basin)
d=pd.DataFrame(rows,columns=['storm_id','name','time','lat','lon','max_wind_kt','min_pressure_mb']).sort_values(['storm_id','time'])
d.loc[d.max_wind_kt<0,'max_wind_kt']=np.nan;d.loc[d.min_pressure_mb<0,'min_pressure_mb']=np.nan
path=out('hurdat2.csv');d.to_csv(path,index=False)
complete({'output_file':str(path),'source':'NHC HURDAT2 via tropycal TrackDataset(basin='+basin+', source=hurdat)','track_points':len(d),'storms':int(d.storm_id.nunique()),
          'rows':len(d),'start':str(d.time.min()),'end':str(d.time.max()),'requested_start':p['start'],'requested_end':p['end'],'units':'kt, mb'})
