import pandas as pd
from dataretrieval import wqp, waterdata
p=inputs()
def as_list(v):
    if v is None or v=='': return None
    return [str(x).strip() for x in (v if isinstance(v,(list,tuple)) else str(v).split(',')) if str(x).strip()]
service=str(p.get('service') or 'wqp')
sites=as_list(p.get('site') or p.get('sites'))
if sites: sites=[s if '-' in s else 'USGS-'+s for s in sites]
bbox=p.get('bbox'); bbox=[float(x) for x in (bbox if isinstance(bbox,(list,tuple)) else str(bbox).split(','))] if bbox else None
huc=as_list(p.get('huc')); chars=as_list(p.get('characteristic')); pcodes=as_list(p.get('parameter_code'))
start=p.get('start'); end=p.get('end')
if not (sites or bbox or huc): fail('wq.fetch.wqp needs a site, bbox or huc')
if service=='wqp':
    kw={'legacy':False,'dataProfile':'fullPhysChem'}
    if sites: kw['siteid']=sites
    if bbox: kw['bBox']=','.join(str(x) for x in bbox)
    if huc: kw['huc']=huc
    if chars: kw['characteristicName']=chars
    if pcodes: kw['pCode']=pcodes
    if start: kw['startDateLo']=pd.Timestamp(start).strftime('%m-%d-%Y')
    if end: kw['startDateHi']=pd.Timestamp(end).strftime('%m-%d-%Y')
    df,_=wqp.get_results(**kw); src='Water Quality Portal WQX 3.0 results (dataretrieval.wqp.get_results)'
elif service=='usgs_samples':
    kw={'service':'results','profile':'fullphyschem'}
    if sites: kw['monitoring_location_id']=sites
    if bbox: kw['bbox']=bbox
    if huc: kw['hydrologic_unit']=huc
    if chars: kw['characteristic']=chars
    if pcodes: kw['usgs_pcode']=pcodes
    if start: kw['activity_start_date_lower']=str(start)
    if end: kw['activity_start_date_upper']=str(end)
    df,_=waterdata.get_samples(**kw); src='USGS Samples data service (dataretrieval.waterdata.get_samples)'
else: fail('service must be wqp or usgs_samples, got '+service)
if df is None or df.empty: fail(f'No {service} results for the requested place, characteristic and period')
def col(c): return df[c] if c in df.columns else pd.Series([None]*len(df),index=df.index)
when=pd.to_datetime(col('Activity_StartDateTime'),utc=True,errors='coerce')
day=pd.to_datetime(col('Activity_StartDate'),errors='coerce')
date=when.dt.strftime('%Y-%m-%dT%H:%M:%SZ').where(when.notna(),day.dt.strftime('%Y-%m-%d'))
value=pd.to_numeric(col('Result_Measure'),errors='coerce'); unit=col('Result_MeasureUnit').astype('string')
# Canonical units: concentrations in mg/L, temperature in degC; other units kept as reported
factor={'ug/l':1e-3,'µg/l':1e-3,'ng/l':1e-6,'mg/l':1.0}
u=unit.str.strip().str.lower()
f=u.map(factor)
canon_value=value.where(f.isna(),value*f); canon_unit=unit.where(f.isna(),'mg/L')
isf=u.isin(['deg f','degf'])
canon_value=canon_value.where(~isf,(value-32)*5/9); canon_unit=canon_unit.where(~isf,'degC')
dl=pd.to_numeric(col('DetectionLimit_MeasureA'),errors='coerce'); dlu=col('DetectionLimit_MeasureUnitA').astype('string').str.strip().str.lower()
dlf=dlu.map(factor)
res=pd.DataFrame({'date':date,'site':col('Location_Identifier'),'characteristic':col('Result_Characteristic'),
    'characteristic_user_supplied':col('Result_CharacteristicUserSupplied'),'usgs_pcode':col('USGSpcode'),
    'sample_fraction':col('Result_SampleFraction'),'speciation':col('Result_MethodSpeciation'),
    'value':canon_value,'unit':canon_unit,'value_reported':value,'unit_reported':unit,
    'detection_condition':col('Result_ResultDetectionCondition'),
    'detection_limit':dl.where(dlf.isna(),dl*dlf),'detection_limit_unit':col('DetectionLimit_MeasureUnitA').where(dlf.isna(),'mg/L'),
    'detection_limit_type':col('DetectionLimit_TypeA'),'qualifier':col('Result_MeasureQualifierCode'),
    'status':col('Result_MeasureStatusIdentifier'),'value_type':col('Result_MeasureType'),'activity_type':col('Activity_TypeCode'),
    'media':col('Activity_Media'),'organization':col('Org_Identifier'),
    'lat':pd.to_numeric(col('Location_Latitude'),errors='coerce'),'lon':pd.to_numeric(col('Location_Longitude'),errors='coerce')})
res=res.sort_values(['site','date']).reset_index(drop=True)
path=out('water_quality_samples.csv'); res.to_csv(path,index=False)
d=res.date.dropna().sort_values()
complete({'output_file':str(path),'service':service,'rows':len(res),'sites':int(res.site.nunique()),
          'characteristics':res.characteristic.dropna().unique().tolist()[:50],
          'start':d.iloc[0] if len(d) else None,'end':d.iloc[-1] if len(d) else None,'requested_start':start,'requested_end':end,
          'non_detects':int(res.detection_condition.notna().sum()),'units':res.unit.dropna().unique().tolist()[:20],'time_zone':'UTC',
          'lat':float(res.lat.dropna().iloc[0]) if res.lat.notna().any() and res.site.nunique()==1 else None,
          'lon':float(res.lon.dropna().iloc[0]) if res.lon.notna().any() and res.site.nunique()==1 else None,'source':src})
