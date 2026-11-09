import pandas as pd
from mhkit.wave.io import ndbc
p=inputs()
station=str(p['station']).strip().lower(); product=p.get('product','stdmet')
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)-pd.Timedelta(seconds=1)
avail=ndbc.available_data(product,buoy_number=station)
if avail is None or len(avail)==0: fail('NDBC lists no historical '+product+' files for station '+station)
years=pd.to_numeric(avail['year'],errors='coerce')
files=avail[(years>=start.year)&(years<=end.year)]
if files.empty: fail('NDBC has no '+product+' yearly files for station '+station+' in '+str(start.year)+'-'+str(end.year)+'; available years: '+str(sorted(years.dropna().astype(int).unique()))[:200])
raw=ndbc.request_data(product,files['filename'])
frames=[]
for key,df in (raw.items() if isinstance(raw,dict) else [(None,raw)]):
    if isinstance(df,dict): df=pd.concat(df.values())
    frames.append(ndbc.to_datetime_index(product,df))
d=pd.concat(frames).sort_index(); d=d[~d.index.duplicated()]
d=d[(d.index>=start)&(d.index<=end)]
if d.empty: fail('No NDBC '+product+' data inside the requested period')
d=d.apply(pd.to_numeric,errors='coerce')
# NDBC missing codes by column (99 is a valid direction, so codes are per column)
codes={'WDIR':999,'MWD':999,'WSPD':99,'GST':99,'WVHT':99,'DPD':99,'APD':99,'VIS':99,'TIDE':99,'PRES':9999,'ATMP':999,'WTMP':999,'DEWP':999}
for c in d.columns:
    code=codes.get(str(c).upper()) if product=='stdmet' else 999
    if code is not None: d[c]=d[c].mask(d[c]>=code)
d.insert(0,'date',d.index); d=d.reset_index(drop=True)
units={'stdmet':'NDBC stdmet units (WSPD/GST m/s, WVHT m, DPD/APD s, PRES hPa, ATMP/WTMP/DEWP degC, WDIR/MWD deg)','swden':'m2/Hz by frequency (Hz) column','swdir':'deg by frequency column','swdir2':'deg by frequency column','swr1':'dimensionless by frequency column','swr2':'dimensionless by frequency column'}
path=out('ndbc_'+station+'_'+product+'.csv'); d.to_csv(path,index=False)
complete({'output_file':str(path),'station':station,'product':product,'rows':len(d),'columns':len(d.columns)-1,'time_zone':'UTC','units':units.get(product),'files':list(files['filename']),
          'start':str(d.date.iloc[0]),'end':str(d.date.iloc[-1]),'requested_start':p['start'],'requested_end':p['end'],'source':'NOAA NDBC historical files via mhkit.wave.io.ndbc'})
