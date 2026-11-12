import pandas as pd
import searvey
from concurrent.futures import ThreadPoolExecutor
p=inputs()
product=p.get('product','hourly_height'); datum=p.get('datum','MSL'); units=p.get('units','metric')
if units!='metric': fail('This script requests metric units (m); got units='+str(units))
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)-pd.Timedelta(seconds=1)
# Threads instead of searvey's default process pool: the runner's script has no __main__ guard for spawned workers.
kw=dict(product=product,datum=datum,units='metric',multiprocessing_executor=ThreadPoolExecutor(max_workers=1))
if product=='predictions': kw['interval']='h'
df=searvey.fetch_coops_station(str(p['station']),start,end,**kw)
if df is None or df.empty: fail('No NOAA CO-OPS data returned for station '+str(p['station'])+' and the requested period')
if 'value' not in df.columns: fail('Unknown searvey CO-OPS schema: '+str(list(df.columns)))
df.index=pd.to_datetime(df.index,utc=True).tz_localize(None)
df=df[~df.index.duplicated(keep='last')].sort_index()
df=df.loc[(df.index>=start)&(df.index<=end)]
if df.empty: fail('No NOAA CO-OPS data inside the requested period')
col='prediction_m' if product=='predictions' else 'water_level_m'
result=pd.DataFrame({'date':df.index,col:pd.to_numeric(df['value'],errors='coerce').to_numpy()})
if 'flags' in df: result['quality_flag']=df['flags'].to_numpy()
path=out(col+'.csv'); result.to_csv(path,index=False)
lat=lon=None; coord_note=None
try:
    st=searvey.get_coops_stations()
    row=st[st.index.astype(str)==str(p['station'])]
    if len(row): lat=float(row.geometry.iloc[0].y); lon=float(row.geometry.iloc[0].x)
except Exception as e: coord_note=f'station coordinates not found: {e}'
complete({'output_file':str(path),'station':str(p['station']),'product':product,'lat':lat,'lon':lon,'datum':datum,'time_zone':'UTC','units':'m','rows':len(result),
          'start':str(result.date.iloc[0]),'end':str(result.date.iloc[-1]),'requested_start':p['start'],'requested_end':p['end'],'missing_values':int(result[col].isna().sum()),'source':'NOAA CO-OPS Data API via searvey',**({'coordinates_note':coord_note} if coord_note else {})})
