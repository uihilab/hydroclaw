import time
import pandas as pd
from noaa_coops import Station
p=inputs()
station=Station(id=str(p['station']))
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])+pd.Timedelta(days=1)-pd.Timedelta(seconds=1)
chunks=[]; gaps=[]
for year in range(start.year,end.year+1):
    a=max(start,pd.Timestamp(year,1,1)); b=min(end,pd.Timestamp(year,12,31,23,59))
    try:
        kw=dict(begin_date=a.strftime('%Y%m%d'),end_date=b.strftime('%Y%m%d'),product=p['product'],datum=p.get('datum','MSL'),units='metric',time_zone='gmt')
        if p['product']=='predictions': kw['interval']='h'
        for attempt in range(5):
            try:
                df=station.get_data(**kw); break
            except Exception as exc:
                # throttling and server errors are transient; anything else is a real failure
                # at most about a minute of waiting in all (5+10+20+40 s would be 75): a longer block fails now
                # with NOAA's message, so the plan reports it instead of sitting until the step times out
                if attempt==3 or not any(c in str(exc) for c in ('403','429','500','502','503','504','Forbidden','Too Many')): raise
                time.sleep(5*2**attempt)
        if df is None or df.empty: gaps.append(year); continue
        chunks.append(df)
    except Exception as exc:
        if 'No data' in str(exc) or 'No Data' in str(exc): gaps.append(year)
        else: raise
if not chunks: fail('No NOAA data returned for requested station and period')
df=pd.concat(chunks).sort_index()
col='prediction_m' if p['product']=='predictions' else 'water_level_m'
value=next((c for c in ['v','Prediction','prediction','value'] if c in df.columns),None)
if value is None: fail('Unknown NOAA value schema: '+str(list(df.columns)))
df.index=pd.to_datetime(df.index,utc=True).tz_localize(None)
df=df[~df.index.duplicated(keep='last')]
df=df.loc[(df.index>=start)&(df.index<=end)]
result=pd.DataFrame({'date':df.index,col:pd.to_numeric(df[value],errors='coerce').to_numpy()})
if 'q' in df: result['quality_flag']=df['q'].to_numpy()
path=out(col+'.csv'); result.to_csv(path,index=False)
ll=getattr(station,'lat_lon',None) or {}
complete({'output_file':str(path),'station':str(p['station']),'lat':float(ll['lat']) if ll.get('lat') is not None else None,'lon':float(ll['lon']) if ll.get('lon') is not None else None,'datum':p.get('datum','MSL'),'time_zone':'UTC','units':'m','rows':len(result),'empty_years':gaps})
