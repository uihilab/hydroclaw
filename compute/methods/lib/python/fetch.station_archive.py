import io, json, urllib.request, urllib.parse
import pandas as pd
from pyproj import Geod
p=inputs()
def lst(v):
    if v is None or v=='' or v==[]: return []
    return [str(s).strip() for s in (v.split(',') if isinstance(v,str) else v) if str(s).strip()]
def get(url,timeout=180):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'HydroClaw'}),timeout=timeout) as r: return r.read().decode('utf-8','replace')
product=str(p.get('product') or 'ghcnd').lower()
stations=lst(p.get('stations')); bbox=lst(p.get('bbox'))
bbox=[float(x) for x in bbox] if bbox else None
lat=float(p['lat']) if p.get('lat') not in (None,'') else None; lon=float(p['lon']) if p.get('lon') not in (None,'') else None
start=pd.Timestamp(p['start']); end=pd.Timestamp(p['end'])
nmax=int(p.get('n_stations') or (1 if bbox is None else 1000))
if not stations and bbox is None and lat is None: fail('Give stations, bbox or lat/lon')
def km(a,b,c,d): return Geod(ellps='WGS84').inv(b,a,d,c)[2]/1000
selection='given station ids'

if product=='ghcnd':
    variables=[v.upper() for v in lst(p.get('variables'))] or ['PRCP','TMAX','TMIN']
    variables=['PRCP' if v in ('PRECIPITATION','PRECIP','PR') else v for v in variables]
    meta={}
    if not stations:
        # Station discovery through NCEI's own search service for the daily-summaries dataset.
        for pad in ([0] if bbox else [0.25,0.5,1.0,2.0]):
            w,s,e,n=bbox if bbox else (lon-pad,lat-pad,lon+pad,lat+pad)
            q=urllib.parse.urlencode({'dataset':'daily-summaries','bbox':f'{n},{w},{s},{e}','startDate':start.strftime('%Y-%m-%dT00:00:00'),'endDate':end.strftime('%Y-%m-%dT23:59:59'),'dataTypes':','.join(variables),'limit':1000})
            res=json.loads(get('https://www.ncei.noaa.gov/access/services/search/v1/data?'+q)).get('results',[])
            for r in res:
                st=r['stations'][0]; types={d['id']:d.get('dateRange',{}) for d in st.get('dataTypes',[])}
                if not all(v in types for v in variables): continue
                full=all(pd.Timestamp(types[v]['start'][:10])<=start and pd.Timestamp(types[v]['end'][:10])>=end for v in variables if types[v].get('start'))
                x,y=r['centroid']; meta[st['id']]={'name':st.get('name'),'lat':y,'lon':x,'full_period':full,'km':km(lat,lon,y,x) if lat is not None else None}
            if meta: break
        if not meta: fail(f'No GHCN-Daily station with {variables} found near the requested place for {start.date()} to {end.date()}')
        ids=sorted(meta,key=lambda k:(not meta[k]['full_period'],meta[k]['km'] or 0))
        stations=ids[:nmax]
        selection=(f'nearest {len(stations)} station(s) to {lat},{lon} with {variables} (stations covering the whole period first)' if bbox is None else f'{len(stations)} station(s) inside bbox with {variables}')+' from the NCEI daily-summaries search service'
    frames=[]
    for i in range(0,len(stations),25):
        q=urllib.parse.urlencode({'dataset':'daily-summaries','stations':','.join(stations[i:i+25]),'startDate':start.strftime('%Y-%m-%d'),'endDate':end.strftime('%Y-%m-%d'),'dataTypes':','.join(variables),'format':'csv','includeAttributes':'true','includeStationName':'true','includeStationLocation':'1','units':'metric'})
        txt=get('https://www.ncei.noaa.gov/access/services/data/v1?'+q,600)
        if txt.strip(): frames.append(pd.read_csv(io.StringIO(txt),dtype=str))
    if not frames: fail('NCEI Access Data Service returned no GHCN-Daily rows for the stations and period')
    raw=pd.concat(frames)
    names={'PRCP':'precip_mm','TMAX':'tmax_c','TMIN':'tmin_c','TAVG':'tavg_c','SNOW':'snow_mm','SNWD':'snwd_mm','AWND':'awnd_m_s','WESD':'wesd_mm','EVAP':'evap_mm'}
    df=pd.DataFrame({'date':pd.to_datetime(raw['DATE']).dt.strftime('%Y-%m-%d'),'site':raw['STATION'],'name':raw.get('NAME'),'lat':pd.to_numeric(raw.get('LATITUDE')),'lon':pd.to_numeric(raw.get('LONGITUDE')),'elevation_m':pd.to_numeric(raw.get('ELEVATION'))})
    units={}
    for v in variables:
        if v not in raw: continue
        col=names.get(v,v.lower()); df[col]=pd.to_numeric(raw[v],errors='coerce')
        flags=raw.get(v+'_ATTRIBUTES',pd.Series('',index=raw.index)).fillna('').str.split(',',expand=True).reindex(columns=[0,1,2])
        df[col+'_mflag']=flags[0].replace('',None); df[col+'_qflag']=flags[1].replace('',None); df[col+'_sflag']=flags[2].replace('',None)
        units[col]={'precip_mm':'mm','tmax_c':'degC','tmin_c':'degC','tavg_c':'degC','snow_mm':'mm','snwd_mm':'mm','awnd_m_s':'m s-1','wesd_mm':'mm','evap_mm':'mm'}.get(col,'NCEI metric units')
    missing=[v for v in variables if v not in raw]
    source='NOAA NCEI GHCN-Daily via Access Data Service (daily-summaries, units=metric)'

elif product=='nclimdiv':
    base='https://www.ncei.noaa.gov/monitoring-content/data/us/climdiv/monthly/current/'
    variables=[v.lower() for v in lst(p.get('variables'))] or ['pcpn','tmpc']
    variables=['pcpn' if v in ('precipitation','precip','pr','prcp','ppt') else 'tmpc' if v in ('tavg','tmean','temperature') else v for v in variables]
    if not stations:
        import geopandas as gpd
        from shapely.geometry import box, Point
        with urllib.request.urlopen(base+'CONUS_CLIMATE_DIVISIONS.shp.zip',timeout=600) as r: div=gpd.read_file(io.BytesIO(r.read()))
        hit=div[div.intersects(box(*bbox) if bbox else Point(lon,lat))]
        if hit.empty: fail('No CONUS climate division at the requested place')
        stations=[str(c).zfill(4) for c in hit['CLIMDIV']]
        selection='climate division(s) '+', '.join(f"{c} {n}" for c,n in zip(stations,hit['NAME']))+' from the NCEI CONUS climate-division polygons'
    stations=[str(s).zfill(4) for s in stations]
    listing=get(base)
    frames=[]; units={}
    for v in variables:
        fname=next((f for f in sorted(set(pd.Series(listing.split('"')).loc[lambda s:s.str.startswith(f'climdiv-{v}dv-')])) ),None)
        if fname is None: fail(f'No nClimDiv divisional file for element {v}')
        w=[2,2,2,4]+[7]*12
        t=pd.read_fwf(io.StringIO(get(base+fname,600)),widths=w,header=None,dtype=str)
        t.columns=['state','division','element','year']+list(range(1,13))
        t['site']=t['state']+t['division']; t=t[t['site'].isin(stations)]
        long=t.melt(id_vars=['site','year'],value_vars=list(range(1,13)),var_name='month',value_name='value')
        long['value']=pd.to_numeric(long['value'],errors='coerce')
        long.loc[long['value'].isin([-99.99,-99.9,-9.99]),'value']=float('nan')
        long['date']=pd.to_datetime(dict(year=long['year'].astype(int),month=long['month'].astype(int),day=1))
        if v in ('pcpn',): long['value']=long['value']*25.4; col='precip_mm'; units[col]='mm (monthly total, from inches)'
        elif v in ('tmpc','tmax','tmin'): long['value']=(long['value']-32)*5/9; col={'tmpc':'tavg_c','tmax':'tmax_c','tmin':'tmin_c'}[v]; units[col]='degC (from degF)'
        elif v in ('cddc','hddc'): long['value']=long['value']*5/9; col=v[:3]+'_degc_days'; units[col]='degC-days (from degF-days)'
        else: col=v; units[col]='index (dimensionless)'
        frames.append(long.set_index(['date','site'])['value'].round(3).rename(col))
    df=pd.concat(frames,axis=1).reset_index().sort_values(['site','date'])
    df=df[(df['date']>=start.replace(day=1))&(df['date']<=end)]
    df['date']=df['date'].dt.strftime('%Y-%m-%d'); missing=[]
    source='NOAA NCEI nClimDiv climate-division monthly files ('+base+')'

elif product=='agrimet':
    variables=[v.upper() for v in lst(p.get('variables'))] or ['PP','MX','MN']
    variables=['PP' if v in ('PRECIPITATION','PRECIP','PR','PRCP') else v for v in variables]
    sites=json.loads(get('https://www.usbr.gov/pn/agrimet/agrimetmap/usbr_map.json'))['features']
    meta={f['properties']['siteid'].lower():{'name':f['properties'].get('title'),'lon':f['geometry']['coordinates'][0],'lat':f['geometry']['coordinates'][1]} for f in sites if 'agrimet' in str(f['properties'].get('type','')).lower()}
    if not stations:
        if bbox: ids=[k for k,m in meta.items() if bbox[0]<=m['lon']<=bbox[2] and bbox[1]<=m['lat']<=bbox[3]]
        else: ids=sorted(meta,key=lambda k:km(lat,lon,meta[k]['lat'],meta[k]['lon']))[:nmax]
        if not ids: fail('No AgriMet station in the requested area (AgriMet covers the Pacific Northwest)')
        stations=ids; selection=f"{len(ids)} AgriMet station(s) from the USBR AgriMet station map"+(f", nearest {ids[0]} at {km(lat,lon,meta[ids[0]]['lat'],meta[ids[0]]['lon']):.1f} km" if not bbox else '')
    conv={'PP':('precip_mm',lambda x:x*25.4,'mm'),'ET':('etr_kp_mm',lambda x:x*25.4,'mm'),'ETRS':('etr_asce_mm',lambda x:x*25.4,'mm'),'ETOS':('eto_asce_mm',lambda x:x*25.4,'mm'),'MX':('tmax_c',lambda x:(x-32)*5/9,'degC'),'MN':('tmin_c',lambda x:(x-32)*5/9,'degC'),'MM':('tavg_c',lambda x:(x-32)*5/9,'degC'),'YM':('tdew_c',lambda x:(x-32)*5/9,'degC'),'UA':('wind_m_s',lambda x:x*0.44704,'m s-1'),'SR':('srad_mj_m2',lambda x:x*0.04184,'MJ m-2 d-1'),'TA':('rh_pct',lambda x:x,'%')}
    frames=[]; units={}
    for sid in stations:
        q='station='+sid+'&format=csv&flags=true'+f'&year={start.year}&month={start.month}&day={start.day}&year={end.year}&month={end.month}&day={end.day}'+''.join('&pcode='+v for v in variables)
        t=pd.read_csv(io.StringIO(get('https://www.usbr.gov/pn-bin/daily.pl?'+q)),dtype=str)
        if t.empty or 'DateTime' not in t: continue
        d=pd.DataFrame({'date':pd.to_datetime(t['DateTime']).dt.strftime('%Y-%m-%d'),'site':sid.upper(),'name':meta.get(sid.lower(),{}).get('name'),'lat':meta.get(sid.lower(),{}).get('lat'),'lon':meta.get(sid.lower(),{}).get('lon')})
        for v in variables:
            c=f'{sid.lower()}_{v.lower()}'
            if c not in t: continue
            s=t[c].fillna('').str.strip(); num=pd.to_numeric(s.str.extract(r'^(-?[\d.]+)')[0],errors='coerce')
            num[num>=998877]=float('nan')
            name,f,u=conv.get(v,(v.lower(),lambda x:x,'AgriMet native'))
            d[name]=f(num).round(3)+0.0; d[name+'_flag']=s.str.extract(r'^-?[\d.]+\s*(\D*)$')[0].replace('',None); units[name]=u
        frames.append(d)
    if not frames: fail('USBR AgriMet returned no rows for the stations and period')
    df=pd.concat(frames); missing=[]
    source='USBR AgriMet daily data service (https://www.usbr.gov/pn-bin/daily.pl)'
else:
    fail(f'product {product} is served by another implementation (meteostat) or is unknown')

value_cols=[c for c in units if c in df]
df=df.dropna(subset=value_cols,how='all') if value_cols else df
if df.empty: fail(f'No {product} values in {start.date()} to {end.date()} for {stations}')
path=out(f'{product}_station_daily.csv' if product!='nclimdiv' else 'nclimdiv_monthly.csv'); df.to_csv(path,index=False)
cov={s:{'first':g['date'].min(),'last':g['date'].max(),'rows':len(g)} for s,g in df.groupby('site')}
complete({'output_file':str(path),'product':product,'rows':len(df),'sites':sorted(df['site'].unique().tolist()),'station_selection':selection,'coverage':cov,'start':df['date'].min(),'end':df['date'].max(),'requested_start':str(start.date()),'requested_end':str(end.date()),'variables':value_cols,'variables_not_returned':missing,'units':units,'source':source,'lat':float(df['lat'].iloc[0]) if 'lat' in df and len(df['site'].unique())==1 and pd.notna(df['lat'].iloc[0]) else None,'lon':float(df['lon'].iloc[0]) if 'lon' in df and len(df['site'].unique())==1 and pd.notna(df['lon'].iloc[0]) else None,'bbox':bbox})
