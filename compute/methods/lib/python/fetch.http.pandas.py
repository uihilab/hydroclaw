import pandas as pd
import numpy as np
import io, json, re
from urllib.request import urlopen, Request
from urllib.parse import urlencode, urlparse
p=inputs()
url=str(p['url']).strip(); lat=float(p['lat']) if p.get('lat') is not None else None; lon=float(p['lon']) if p.get('lon') is not None else None
extra={k:v for k,v in p.items() if k not in ('url','lat','lon','start','end') and isinstance(v,(str,int,float))}
def get(u,accept=None):
    return urlopen(Request(u,headers={'Accept':accept} if accept else {}),timeout=120).read().decode('utf-8','replace')
host=urlparse(url).netloc

if 'usdmdataservices.unl.edu' in host:
    # U.S. Drought Monitor county statistics: county FIPS of the point from the Census Bureau geocoder.
    if lat is None or lon is None: fail('lat and lon are required for the USDM county statistics')
    g=json.loads(get('https://geocoding.geo.census.gov/geocoder/geographies/coordinates?'+urlencode({'x':lon,'y':lat,'benchmark':'Public_AR_Current','vintage':'Current_Current','layers':'Counties','format':'json'})))
    counties=g['result']['geographies'].get('Counties') or []
    if not counties: fail('The Census geocoder found no U.S. county at lat=%s lon=%s'%(lat,lon))
    fips=counties[0]['GEOID']; county=counties[0]['NAME']
    start=pd.Timestamp(p.get('start') or '2000-01-01'); end=pd.Timestamp(p.get('end') or pd.Timestamp.today().normalize())
    q={'aoi':fips,'startdate':'%d/%d/%d'%(start.month,start.day,start.year),'enddate':'%d/%d/%d'%(end.month,end.day,end.year),'statisticsType':1}
    base=url.rstrip('/')+'/'
    a=pd.read_csv(io.StringIO(get(base+'GetDroughtSeverityStatisticsByAreaPercent?'+urlencode(q),'text/csv')),dtype={'FIPS':str})
    b=pd.read_csv(io.StringIO(get(base+'GetDSCI?'+urlencode(q),'text/csv')),dtype={'FIPS':str})
    if a.empty: fail('USDM returned no county statistics for '+county+' in the requested period')
    a['date']=pd.to_datetime(a['MapDate'].astype(str),format='%Y%m%d'); b['date']=pd.to_datetime(b['MapDate'].astype(str),format='%Y%m%d')
    d=a.merge(b[['date','DSCI']],on='date',how='left').sort_values('date')
    result=pd.DataFrame({'date':d['date'].dt.strftime('%Y-%m-%d'),'d1_pct':d['D1'],'dsci':d['DSCI'],'none_pct':d['None'],'d0_pct':d['D0'],'d2_pct':d['D2'],'d3_pct':d['D3'],'d4_pct':d['D4']})
    path=out('usdm_county_'+fips+'.csv'); result.to_csv(path,index=False)
    complete({'output_file':str(path),'rows':len(result),'fips':fips,'county':county,'lat':lat,'lon':lon,'start':result.date.iloc[0],'end':result.date.iloc[-1],
              'requested_start':str(start.date()),'requested_end':str(end.date()),'units':'percent of county area (cumulative: dN_pct = DN or worse); DSCI 0-500',
              'source':base+'GetDroughtSeverityStatisticsByAreaPercent and GetDSCI (statisticsType=1)'})

elif 'hdsc.nws.noaa.gov' in host and 'fe_text' in url:
    # NOAA Atlas 14 PFDS: the mean table plus the 90% interval tables (fe_text_lwr / fe_text_uppr).
    if lat is None or lon is None: fail('lat and lon are required for NOAA Atlas 14 PFDS')
    q=urlencode({'lat':lat,'lon':lon,**extra})
    def table(u):
        text=get(u+'?'+q)
        lines=text.splitlines(); i=next((k for k,l in enumerate(lines) if l.startswith('by duration for ARI')),None)
        if i is None: fail('NOAA Atlas 14 returned no estimates for lat=%s lon=%s (outside Atlas 14 coverage?): '%(lat,lon)+' '.join(lines[:3])[:200])
        aris=[int(v) for v in lines[i].split(':,')[1].split(',')]
        rows=[]
        for l in lines[i+1:]:
            m=re.match(r'^\s*([0-9]+-(?:min|hr|day)):,\s*(.*)$',l)
            if not m: break
            for ari,v in zip(aris,m.group(2).split(',')): rows.append((m.group(1),ari,float(v)))
        return pd.DataFrame(rows,columns=['duration','return_period_yr','value']),lines
    mean,lines=table(url)
    header={l.split(':',1)[0].strip():l.split(':',1)[1].strip() for l in lines[:12] if ':' in l}
    unit='in' if str(extra.get('units','english'))=='english' else 'mm'
    if str(extra.get('data','depth'))=='intensity': unit+='_per_hr'
    name=str(extra.get('data','depth'))+'_'+unit
    result=mean.rename(columns={'value':name})
    if url.endswith('fe_text_mean.csv'):
        for tag,col in (('lwr','lower_'+unit),('uppr','upper_'+unit)):
            b,_=table(url.replace('fe_text_mean.csv','fe_text_'+tag+'.csv'))
            result=result.merge(b.rename(columns={'value':col}),on=['duration','return_period_yr'],how='left')
    path=out('atlas14_pfds.csv'); result.to_csv(path,index=False)
    complete({'output_file':str(path),'rows':len(result),'lat':lat,'lon':lon,'units':unit,'series':extra.get('series'),'atlas':header.get('NOAA Atlas 14 Volume 8 Version 2',None) or next((l for l in lines[:3] if 'Atlas 14' in l),None),
              'project_area':header.get('Project area'),'interval':'90% confidence bounds' if 'lower_'+unit in result else None,'source':url+'?'+q})

else:
    # A plain published table (CSV or whitespace-delimited text); rows nearest the location are kept when it has coordinates.
    full=url+('?'+urlencode(extra) if extra else '')
    text=get(full)
    d=pd.read_csv(io.StringIO(text),sep=None,engine='python',comment='#')
    if d.shape[1]==1: d=pd.read_csv(io.StringIO(text),sep=r'\s+',comment='#')
    if d.empty: fail('The table at '+full+' has no rows')
    cols={c.lower():c for c in d.columns}
    la=next((cols[c] for c in ('lat','latitude','y') if c in cols),None); lo=next((cols[c] for c in ('lon','long','longitude','x') if c in cols),None)
    note=None
    if la and lo and lat is not None and lon is not None:
        dist=((pd.to_numeric(d[la],errors='coerce')-lat)**2+(pd.to_numeric(d[lo],errors='coerce')-lon)**2)**0.5
        d=d[dist==dist.min()]; note='rows at the nearest coordinates, %.4f deg (lat/lon distance) from the request'%float(dist.min())
    path=out('table.csv'); d.to_csv(path,index=False)
    complete({'output_file':str(path),'rows':len(d),'columns':list(map(str,d.columns))[:30],'lat':lat,'lon':lon,'selection':note,'source':full})
