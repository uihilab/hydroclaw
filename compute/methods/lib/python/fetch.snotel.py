import pandas as pd
from metloom.pointdata import SnotelPointData
p=inputs()
station=str(p.get('station') or '')
if len(station.split(':'))!=3: fail('station must be a SNOTEL triplet such as 663:CO:SNTL')
el=p.get('elements') or ['WTEQ','PREC','TAVG','SNWD']
el=[e.strip().upper() for e in (el if isinstance(el,(list,tuple)) else str(el).split(',')) if e.strip()]
V=SnotelPointData.ALLOWED_VARIABLES
cols={'WTEQ':(V.SWE,'swe_mm'),'PREC':(V.PRECIPITATIONACCUM,'precipitation_cumulative_mm'),'TAVG':(V.TEMPAVG,'tavg_c'),
      'TMAX':(V.TEMPMAX,'tmax_c'),'TMIN':(V.TEMPMIN,'tmin_c'),'SNWD':(V.SNOWDEPTH,'snow_depth_mm'),'PRCP':(V.PRECIPITATION,'precipitation_increment_mm')}
bad=[e for e in el if e not in cols]
if bad: fail(f'Elements not served by metloom: {bad} (use {list(cols)})')
if not (p.get('start') and p.get('end')): fail('start and end are required')
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])
pt=SnotelPointData(station,station)
# one day earlier so the first requested day has a precipitation difference
df=pt.get_daily_data((start-pd.Timedelta(days=1)).to_pydatetime(),end.to_pydatetime(),[cols[e][0] for e in el])
if df is None or len(df)==0: fail(f'No SNOTEL data for {station} between {start.date()} and {end.date()}')
df=pd.DataFrame(df.reset_index().drop(columns='geometry',errors='ignore'))
# NRCS daily values are stamped at local midnight; keep the calendar date
res=pd.DataFrame({'date':pd.to_datetime(df['datetime']).dt.tz_convert('Etc/GMT+8').dt.normalize().dt.tz_localize(None)})
absent=[]
for e in el:
    name=cols[e][0].name
    if name not in df:
        # The station reported nothing for this element in the period (e.g. no temperature sensor yet)
        res[cols[e][1]]=float('nan'); absent.append(e); continue
    v=pd.to_numeric(df[name],errors='coerce'); u=df.get(name+'_units',pd.Series(['']*len(df))).astype(str)[v.notna().to_numpy()]  # units of reported values only (years without a sensor have none)
    if (u=='degF').all(): v=(v-32)*5/9
    elif (u=='in').all(): v=v*25.4
    elif not u.isin(['degC','mm']).all(): fail(f'Unexpected units for {name}: {sorted(u.unique())}')
    res[cols[e][1]]=v.round(2).to_numpy()
res=res.sort_values('date').drop_duplicates('date').reset_index(drop=True)
if 'PREC' in el:
    # Daily precipitation from the accumulated gauge; negative steps (resets, gauge noise) set missing
    pr=res['precipitation_cumulative_mm'].diff(); pr[pr<0]=float('nan'); pr[res['date'].diff()!=pd.Timedelta(days=1)]=float('nan')
    res['precipitation_mm']=pr.round(2)
res=res[(res.date>=start)&(res.date<=end)]
if res.empty: fail(f'SNOTEL {station} has no data between {start.date()} and {end.date()}')
res['station']=station; res['date']=res['date'].dt.strftime('%Y-%m-%d')
path=out('snotel_daily.csv'); res.to_csv(path,index=False)
g=pt.metadata
complete({'output_file':str(path),'station':station,'rows':len(res),'start':res.date.iloc[0],'end':res.date.iloc[-1],
          'requested_start':str(start.date()),'requested_end':str(end.date()),'missing_days':int((end-start).days+1-len(res)),
          'lat':float(g.y),'lon':float(g.x),'elevation_m':round(float(g.z)*0.3048,1) if g.has_z else None,'elements':el,'elements_not_reported':absent,
          'units':{'swe_mm':'mm','precipitation_mm':'mm/day','precipitation_cumulative_mm':'mm','tavg_c':'degC','snow_depth_mm':'mm'},
          'source':'NRCS SNOTEL daily data (metloom.pointdata.SnotelPointData.get_daily_data)'})
