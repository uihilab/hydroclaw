import pandas as pd
import numpy as np
import searvey
p=inputs()
station=str(p['station']).strip().lower(); product=p.get('product','stdmet')
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)-pd.Timedelta(seconds=1)
d=searvey.fetch_ndbc_station(station,product,start,end)
if d is None or d.empty: fail('searvey returned no NDBC '+product+' data for station '+station+' in the requested period (searvey/ndbc-api returns an empty table on any download or parse error)')
d.index=pd.to_datetime(d.index); d=d.sort_index(); d=d[(d.index>=start)&(d.index<=end)]
if d.empty: fail('No NDBC '+product+' data inside the requested period')
d=d.apply(pd.to_numeric,errors='coerce')
missing=[99.0,999.0,9999.0] if product=='stdmet' else [999.0]
d=d.mask(d.isin(missing))
d.insert(0,'date',d.index); d=d.reset_index(drop=True)
units={'stdmet':'NDBC stdmet units (WSPD/GST m/s, WVHT m, DPD/APD s, PRES hPa, ATMP/WTMP/DEWP degC, WDIR/MWD deg)','swden':'m2/Hz by frequency (Hz) column','swdir':'deg by frequency column','swdir2':'deg by frequency column','swr1':'dimensionless by frequency column','swr2':'dimensionless by frequency column'}
path=out('ndbc_'+station+'_'+product+'.csv'); d.to_csv(path,index=False)
complete({'output_file':str(path),'station':station,'product':product,'rows':len(d),'columns':len(d.columns)-1,'time_zone':'UTC','units':units.get(product),
          'start':str(d.date.iloc[0]),'end':str(d.date.iloc[-1]),'requested_start':p['start'],'requested_end':p['end'],'source':'NOAA NDBC via searvey.fetch_ndbc_station'})
