import io, urllib.request
import numpy as np, pandas as pd
p=inputs()
index=str(p.get('index') or '').lower().replace('-','').replace('.','')
cpc='https://www.cpc.ncep.noaa.gov/'
src={'oni':cpc+'data/indices/oni.ascii.txt','roni':cpc+'data/indices/RONI.ascii.txt','nino34':cpc+'data/indices/ersst5.nino.mth.91-20.ascii',
     'nao':cpc+'products/precip/CWlink/pna/norm.nao.monthly.b5001.current.ascii','ao':cpc+'products/precip/CWlink/daily_ao_index/monthly.ao.index.b50.current.ascii',
     'pna':cpc+'products/precip/CWlink/pna/norm.pna.monthly.b5001.current.ascii','pdo':'https://www.ncei.noaa.gov/pub/data/cmb/ersst/v5/index/ersst.v5.pdo.dat',
     'amo':'https://psl.noaa.gov/data/correlation/amon.us.long.data'}
if index not in src: fail(f'index must be one of {sorted(src)}')
url=src[index]
with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'HydroClaw'}),timeout=120) as r: txt=r.read().decode('utf-8','replace')
note=''
if index in ('oni','roni'):
    t=pd.read_csv(io.StringIO(txt),sep=r'\s+')
    seas=['DJF','JFM','FMA','MAM','AMJ','MJJ','JJA','JAS','ASO','SON','OND','NDJ']
    # 3-month running season, dated at its centre month (DJF -> January)
    t['month']=t['SEAS'].map({s:i+1 for i,s in enumerate(seas)})
    df=pd.DataFrame({'date':pd.to_datetime(dict(year=t['YR'],month=t['month'],day=1)),'value':t['ANOM']})
    if index=='oni': df['sst_total']=t['TOTAL'].values
    unit='degC anomaly (3-month running mean, dated at centre month)'
elif index=='nino34':
    t=pd.read_csv(io.StringIO(txt),sep=r'\s+',header=None,skiprows=1)
    df=pd.DataFrame({'date':pd.to_datetime(dict(year=t[0],month=t[1],day=1)),'value':t[9],'sst_total':t[8]})
    unit='degC anomaly (ERSSTv5, 1991-2020 base)'
elif index in ('nao','ao','pna'):
    t=pd.read_csv(io.StringIO(txt),sep=r'\s+',header=None)
    df=pd.DataFrame({'date':pd.to_datetime(dict(year=t[0],month=t[1],day=1)),'value':t[2]}); unit='standardized index'
else:
    lines=txt.splitlines()
    rows=[l.split() for l in lines if len(l.split())==13 and l.split()[0].isdigit()]
    t=pd.DataFrame(rows).astype(float)
    df=t.melt(id_vars=0,var_name='month',value_name='value').rename(columns={0:'year'})
    df['date']=pd.to_datetime(dict(year=df['year'].astype(int),month=df['month'].astype(int),day=1)); df=df[['date','value']]
    unit='standardized index' if index=='pdo' else 'degC anomaly (AMO, unsmoothed, Enfield et al. 2001)'
for c in [c for c in df.columns if c!='date']:
    df[c]=pd.to_numeric(df[c],errors='coerce'); df.loc[df[c].abs()>=99.9,c]=np.nan
df=df.sort_values('date').drop_duplicates('date')
start=pd.Timestamp(p['start']) if p.get('start') else df['date'].min(); end=pd.Timestamp(p['end']) if p.get('end') else df['date'].max()
df=df[(df['date']>=start.replace(day=1))&(df['date']<=end)].dropna(subset=['value'])
if df.empty: fail(f'{index} has no values in {start.date()} to {end.date()}')
path=out(f'{index}_monthly.csv'); df.assign(date=df['date'].dt.strftime('%Y-%m-%d')).to_csv(path,index=False)
full=pd.date_range(df['date'].min(),df['date'].max(),freq='MS')
complete({'output_file':str(path),'index':index,'rows':len(df),'start':str(df['date'].min().date()),'end':str(df['date'].max().date()),'requested_start':str(start.date()),'requested_end':str(end.date()),'missing_months':int(len(full)-len(df)),'units':unit,'source':url})
