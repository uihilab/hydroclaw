import pandas as pd
import numpy as np
p=inputs()
station=str(p['station']).strip(); product=p.get('product','rlr.monthly')
if product not in ('rlr.monthly','rlr.annual'): fail('product must be rlr.monthly or rlr.annual; got '+str(product))
url='https://psmsl.org/data/obtaining/'+product+'.data/'+station+'.rlrdata'
try: d=pd.read_csv(url,sep=';',header=None,na_values=-99999,names=['decimal_year','msl_mm','missing_days','flag'],dtype={'flag':str},skipinitialspace=True)
except Exception as exc: fail('PSMSL file not available for station '+station+': '+str(exc))
d=d.dropna(subset=['decimal_year'])
if d.empty or d['msl_mm'].notna().sum()==0: fail('PSMSL returned no valid values for station '+station)
year=np.floor(d['decimal_year']).astype(int)
if product=='rlr.monthly':
    month=np.floor((d['decimal_year']-year)*12).astype(int)+1
    date=pd.to_datetime(pd.DataFrame({'year':year,'month':month,'day':1}))
else:
    date=pd.to_datetime(pd.DataFrame({'year':year,'month':1,'day':1}))
d.insert(0,'date',date.dt.strftime('%Y-%m-%d'))
d['msl_m']=d['msl_mm']/1000.0
d['missing_days']=pd.to_numeric(d['missing_days'],errors='coerce')
d['flag']=d['flag'].astype(str).str.strip()
result=d[['date','decimal_year','msl_m','missing_days','flag']]
path=out('psmsl_'+product.replace('.','_')+'_'+station+'.csv'); result.to_csv(path,index=False)
meta=pd.read_csv('https://psmsl.org/data/obtaining/'+product+'.data/filelist.txt',sep=';',header=None,skipinitialspace=True)
row=meta[meta[0]==int(station)]
valid=result.dropna(subset=['msl_m'])
complete({'output_file':str(path),'station':station,'name':str(row.iloc[0,3]).strip() if len(row) else None,'lat':float(row.iloc[0,1]) if len(row) else None,'lon':float(row.iloc[0,2]) if len(row) else None,
          'product':product,'units':'m above the station RLR datum','rows':len(result),'valid_values':len(valid),'start':valid.date.iloc[0],'end':valid.date.iloc[-1],'source':url})
