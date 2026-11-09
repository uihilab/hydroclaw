import pandas as pd
from dataretrieval import waterdata
p=inputs()
def as_list(v):
    if v is None or v=='': return []
    return [str(x).strip() for x in (v if isinstance(v,(list,tuple)) else str(v).split(',')) if str(x).strip()]
sites=[s if s.upper().startswith('USGS-') else 'USGS-'+s for s in as_list(p.get('site') or p.get('sites'))]
pcodes=[c.zfill(5) for c in as_list(p.get('parameter_code'))]
service=str(p.get('service') or 'continuous').lower()
service={'iv':'continuous','instantaneous':'continuous','uv':'continuous','dv':'daily'}.get(service,service)  # USGS service names
start=p.get('start'); end=p.get('end')
if not sites: fail('site is required')
if not pcodes: fail('parameter_code is required (e.g. 00010, 00095, 00300, 63680, 99133)')
if not (start and end): fail('start and end are required')
kw=dict(monitoring_location_id=sites,parameter_code=pcodes,time=f'{start}/{end}')
if service=='continuous': df,_=waterdata.get_continuous(**kw); fn='dataretrieval.waterdata.get_continuous'
elif service=='daily': df,_=waterdata.get_daily(**kw); fn='dataretrieval.waterdata.get_daily'
else: fail('service must be continuous or daily, got '+service)
if df is None or df.empty: fail(f'No {service} values for {sites} parameter codes {pcodes} between {start} and {end}')
df=pd.DataFrame(df.drop(columns='geometry',errors='ignore'))
names={'00010':'water_temperature','00095':'specific_conductance','00300':'dissolved_oxygen','00400':'ph','63680':'turbidity',
       '99133':'nitrate_plus_nitrite','80154':'suspended_sediment_concentration','80155':'suspended_sediment_discharge','00060':'discharge','00065':'gage_height'}
stat={'00001':'max','00002':'min','00003':'mean','00008':'median','00011':'instantaneous'}
v=pd.to_numeric(df['value'],errors='coerce'); u=df['unit_of_measure'].astype(str)
# Canonical units: degC, mg/L, m3/s, m; others kept as reported (leading underscore of USGS labels dropped)
conv={'degF':(lambda x:(x-32)*5/9,'degC'),'mg/l':(lambda x:x,'mg/L'),'ug/l':(lambda x:x*1e-3,'mg/L'),
      'ft^3/s':(lambda x:x*0.028316846592,'m^3/s'),'ft':(lambda x:x*0.3048,'m')}
val=v.copy(); unit=u.str.lstrip('_')
for k,(f,cu) in conv.items():
    m=u==k; val[m]=f(v[m]); unit[m]=cu
t=pd.to_datetime(df['time'],utc=True,errors='coerce')
res=pd.DataFrame({'date':t.dt.strftime('%Y-%m-%dT%H:%M:%SZ' if service=='continuous' else '%Y-%m-%d'),'site':df['monitoring_location_id'],
    'parameter_code':df['parameter_code'],'variable':df['parameter_code'].map(names),'statistic':df['statistic_id'].map(stat).fillna(df['statistic_id']),
    'value':val,'unit':unit,'value_reported':v,'unit_reported':u,'approval_status':df['approval_status'],
    'qualifier':df['qualifier'].map(lambda q:None if q is None or (isinstance(q,float) and pd.isna(q)) else (','.join(map(str,q)) if isinstance(q,(list,tuple)) else str(q))),
    'time_series_id':df['time_series_id']}).sort_values(['site','parameter_code','statistic','date']).reset_index(drop=True)
path=out(f'water_quality_{service}.csv'); res.to_csv(path,index=False)
missing=[c for c in pcodes if c not in set(res.parameter_code)]
complete({'output_file':str(path),'service':service,'rows':len(res),'sites':sorted(res.site.unique().tolist()),'parameter_codes':sorted(res.parameter_code.unique().tolist()),
          'parameter_codes_without_data':missing,'start':res.date.min(),'end':res.date.max(),'requested_start':start,'requested_end':end,'time_zone':'UTC',
          'units':res.groupby('parameter_code')['unit'].first().to_dict(),'approval':res.approval_status.value_counts().astype(int).to_dict(),
          'source':f'USGS Water Data OGC API ({fn})'})
