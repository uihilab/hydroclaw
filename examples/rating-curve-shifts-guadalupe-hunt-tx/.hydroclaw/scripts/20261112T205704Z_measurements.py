import pandas as pd
from dataretrieval import waterdata
p=inputs()
site=str(p.get('site') or p.get('sites') or '').strip()
if not site: fail('site (USGS site number) is required')
site=site if site.upper().startswith('USGS-') else 'USGS-'+site
start=str(p.get('start') or '1800-01-01'); end=str(p.get('end') or pd.Timestamp.utcnow().strftime('%Y-%m-%d'))
df,_=waterdata.get_field_measurements(monitoring_location_id=site,parameter_code=['00060','00065'],time=f'{start}/{end}')
if df is None or df.empty: fail(f'No field measurements for {site} between {start} and {end}')
df=pd.DataFrame(df.drop(columns='geometry',errors='ignore'))
# Visit time: date plus time of day (UTC offset carried by the service)
tod=df['time_of_day'].astype(str).where(df['time_of_day'].notna(),'00:00:00+00:00')
df['datetime']=pd.to_datetime(pd.to_datetime(df['time']).dt.strftime('%Y-%m-%d')+'T'+tod,utc=True,errors='coerce')
df['value']=pd.to_numeric(df['value'],errors='coerce')
q=df[df.parameter_code=='00060']
gh=df[df.parameter_code=='00065']
# Gage height of the visit: the mean gage height reading, else the mean of the visit's readings
ghm=gh[gh.reading_type.astype(str).str.lower()=='meangageheight'].groupby('field_visit_id')['value'].mean()
gha=gh.groupby('field_visit_id')['value'].mean()
gh_visit=ghm.combine_first(gha)
ghu=gh.groupby('field_visit_id')['unit_of_measure'].first()
rows=[]
for _,r in q.sort_values('datetime').iterrows():
    v=r['field_visit_id']; h=gh_visit.get(v); hu=ghu.get(v)
    qcf=r['value'] if r['unit_of_measure']=='ft^3/s' else None
    if r['unit_of_measure'] not in ('ft^3/s','m^3/s'): fail('Unexpected discharge unit '+str(r['unit_of_measure']))
    qm=qcf*0.028316846592 if qcf is not None else r['value']
    hm=None if h is None or pd.isna(h) else (h*0.3048 if hu=='ft' else h)
    rows.append({'date':r['datetime'].strftime('%Y-%m-%dT%H:%M:%SZ') if pd.notna(r['datetime']) else None,'site':site,'field_visit_id':v,
                 'discharge_m3s':qm,'gage_height_m':hm,'discharge_cfs':qcf,'gage_height_ft':h if hu=='ft' else None,
                 'measurement_rated':r.get('measurement_rated'),'observing_procedure':r.get('observing_procedure'),'control_condition':r.get('control_condition'),
                 'approval_status':r.get('approval_status'),'qualifier':r.get('qualifier'),'measuring_agency':r.get('measuring_agency')})
if not rows: fail(f'No discharge measurements for {site} between {start} and {end}')
res=pd.DataFrame(rows)
path=out('field_measurements.csv'); res.to_csv(path,index=False)
complete({'output_file':str(path),'site':site,'rows':len(res),'paired_with_gage_height':int(res.gage_height_m.notna().sum()),
          'start':res.date.dropna().iloc[0],'end':res.date.dropna().iloc[-1],'requested_start':start,'requested_end':end,
          'units':{'discharge_m3s':'m3/s','gage_height_m':'m','discharge_cfs':'ft3/s','gage_height_ft':'ft'},'time_zone':'UTC',
          'ratings':res.measurement_rated.fillna('unrated').value_counts().astype(int).to_dict(),'source':'USGS Water Data API field-measurements (dataretrieval.waterdata.get_field_measurements)'})
