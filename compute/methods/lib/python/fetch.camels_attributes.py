import pandas as pd
import pygeohydro
p=inputs()
def as_list(v):
    if v is None or v=='': return []
    return [str(x).strip() for x in (v if isinstance(v,(list,tuple)) else str(v).split(',')) if str(x).strip()]
sites=[s.upper().replace('USGS-','').zfill(8) for s in as_list(p.get('sites') or p.get('site') or p.get('gauge_id'))]
want=as_list(p.get('attributes'))
attrs,_=pygeohydro.get_camels()
if attrs is None or attrs.empty: fail('CAMELS attribute table could not be read')
df=pd.DataFrame(attrs.drop(columns='geometry',errors='ignore'))
df.index=df.index.astype(str).str.zfill(8); df.index.name='gauge_id'
if sites:
    miss=[s for s in sites if s not in df.index]
    if miss: fail(f'Gauges not in CAMELS-US (671 basins): {miss}')
    df=df.loc[sites]
if want:
    bad=[a for a in want if a not in df.columns]
    if bad: fail(f'Unknown CAMELS attributes {bad}; available: {list(df.columns)}')
    df=df[want]
path=out('camels_attributes.csv'); df.reset_index().to_csv(path,index=False)
one=len(df)==1 and {'gauge_lat','gauge_lon'}<=set(df.columns)
complete({'output_file':str(path),'rows':len(df),'attributes':len(df.columns),'sites':df.index.tolist()[:50],
          'lat':float(df['gauge_lat'].iloc[0]) if one else None,'lon':float(df['gauge_lon'].iloc[0]) if one else None,
          'source':'CAMELS-US attributes v2.0 (Addor et al. 2017) via pygeohydro.get_camels (HydroShare)'})
