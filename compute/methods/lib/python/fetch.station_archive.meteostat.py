import pandas as pd
import meteostat as ms
from meteostat.parameters import DEFAULT_PARAMETERS, Granularity
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
stations=lst(p.get('stations')); bbox=[float(x) for x in lst(p.get('bbox'))] or None
lat=float(p['lat']) if p.get('lat') not in (None,'') else None; lon=float(p['lon']) if p.get('lon') not in (None,'') else None
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])
alias={'precipitation':'prcp','precip':'prcp','pr':'prcp','tmax':'tmax','tmin':'tmin','tavg':'temp','temperature':'temp'}
variables=[alias.get(v.lower(),v.lower()) for v in lst(p.get('variables'))]
params=[ms.Parameter(v) for v in variables] if variables else None
nmax=int(p.get('n_stations') or (len(stations) if stations else 1 if bbox is None else 100))
selection='given station ids'
if not stations:
    if bbox:
        cy,cx=(bbox[1]+bbox[3])/2,(bbox[0]+bbox[2])/2
        near=ms.stations.nearby(ms.Point(cy,cx),radius=int(111000*max(bbox[2]-bbox[0],bbox[3]-bbox[1])),limit=500)
        near=near[(near.longitude>=bbox[0])&(near.longitude<=bbox[2])&(near.latitude>=bbox[1])&(near.latitude<=bbox[3])]
    elif lat is not None:
        near=ms.stations.nearby(ms.Point(lat,lon),radius=int(p.get('radius_m') or 100000),limit=25)
    else: fail('Give stations, bbox or lat/lon')
    if near.empty: fail('No Meteostat station near the requested place')
    stations=list(near.index)
spec={s.id.value:s.unit.name for s in DEFAULT_PARAMETERS if s.granularity==Granularity.DAILY}
frames=[]; dropped={}
for sid in stations:
    if len(frames)>=nmax: break
    df=ms.daily(sid,start.to_pydatetime(),end.to_pydatetime(),parameters=params).fetch(sources=True,location=True)
    if df is None or df.empty: continue
    df=df.reset_index(); drop={}
    for c in [c for c in df.columns if c in spec and c+'_source' in df]:
        model=df[c+'_source'].astype(str).str.contains('metno_forecast|mosmix',na=False)
        drop[c]=int(model.sum()); df.loc[model,c]=None
    df=df.dropna(subset=[c for c in df.columns if c in spec],how='all')
    if df.empty or any(v not in df or df[v].isna().all() for v in variables): continue
    if 'station' not in df: df.insert(0,'station',sid)
    frames.append(df); dropped[sid]=drop
if not frames: fail(f'Meteostat returned no daily data for {stations[:10]} in {start.date()} to {end.date()}')
df=pd.concat(frames).rename(columns={'station':'site','time':'date','latitude':'lat','longitude':'lon'})
df['date']=pd.to_datetime(df['date']).dt.strftime('%Y-%m-%d')
if p.get('stations') in (None,'',[]): selection=('nearest' if bbox is None else 'inside bbox')+f": {sorted(df['site'].unique())} from Meteostat station metadata (first {nmax} with observed values of every requested variable)"+(f", {near.loc[df['site'].iloc[0],'distance']/1000:.1f} km away" if bbox is None else '')
value_cols=[c for c in df.columns if c in spec]
df=df.dropna(subset=value_cols,how='all')
if df.empty: fail('Meteostat rows have no values in the requested period')
path=out('meteostat_daily.csv'); df.to_csv(path,index=False)
one=df['site'].nunique()==1
complete({'output_file':str(path),'product':'meteostat','rows':len(df),'sites':sorted(df['site'].unique().tolist()),'station_selection':selection,'coverage':{s:{'first':g['date'].min(),'last':g['date'].max(),'rows':len(g)} for s,g in df.groupby('site')},'start':df['date'].min(),'end':df['date'].max(),'requested_start':str(start.date()),'requested_end':str(end.date()),'variables':value_cols,'units':{c:spec[c] for c in value_cols},'source':'Meteostat daily (meteostat.daily); *_source columns name the provider of each value','model_values_set_missing':dropped,'note':'values Meteostat filled from forecast models (metno_forecast, DWD MOSMIX) are set to missing: station observations only','lat':float(df['lat'].iloc[0]) if one and 'lat' in df else None,'lon':float(df['lon'].iloc[0]) if one and 'lon' in df else None,'bbox':bbox})
