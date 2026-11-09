import pandas as pd
from pynhd import NLDI
from pynhd.nhdplus_derived import nhdplus_attrs_s3
p=inputs()
def as_list(v):
    if v is None or v=='': return []
    return [str(x).strip() for x in (v if isinstance(v,(list,tuple)) else str(v).split(',')) if str(x).strip()]
sites=[s if s.upper().startswith('USGS-') else 'USGS-'+s for s in as_list(p.get('sites') or p.get('site'))]
nldi=NLDI()
# Index each gage (or the point) to its NHDPlus COMID through the NLDI
places=[]
for s in sites:
    f=nldi.getfeature_byid('nwissite',s)
    if f is None or f.empty: fail(f'NLDI has no NWIS site {s}')
    g=f.geometry.iloc[0]; places.append({'site':s,'comid':int(f['comid'].iloc[0]),'name':f['name'].iloc[0],'lat':g.y,'lon':g.x})
if not sites:
    if p.get('lat') is None or p.get('lon') is None: fail('fetch.nldi_characteristics needs sites or lat and lon')
    lat,lon=float(p['lat']),float(p['lon'])
    c=nldi.comid_byloc((lon,lat))
    if c is None or c.empty: fail(f'NLDI could not index the point {lat},{lon} to a COMID')
    places.append({'site':f'{lat},{lon}','comid':int(c['comid'].iloc[0]),'name':None,'lat':lat,'lon':lon})
meta=nhdplus_attrs_s3().drop_duplicates('ID').set_index('ID')
attrs=[a.upper() for a in as_list(p.get('attributes'))]
default=not attrs
if default:
    # Total-upstream (TOT_) characteristics covering topography, climate, hydrology and soils
    attrs=['TOT_BASIN_AREA','TOT_ELEV_MEAN','TOT_BASIN_SLOPE','TOT_STREAM_SLOPE','TOT_PPT7100_ANN','TOT_TAV7100_ANN','TOT_PET','TOT_PRSNOW',
           'TOT_RUN7100','TOT_BFI','TOT_TWI','TOT_CLAYAVE','TOT_SANDAVE','TOT_SILTAVE','TOT_PERMAVE','TOT_AWCAVE']
bad=[a for a in attrs if a not in meta.index]
if bad: fail(f'Unknown NHDPlus characteristics {bad}; ids are TOT_ (total upstream), ACC_ (accumulated) or CAT_ (local catchment), see pynhd.nhdplus_derived.nhdplus_attrs_s3()')
vals=NLDI.get_characteristics(attrs,[q['comid'] for q in places])
if vals is None or vals.empty: fail('No characteristics returned for COMIDs '+str([q['comid'] for q in places]))
rows=[]
for q in places:
    if q['comid'] not in vals.index: fail(f"No characteristics for COMID {q['comid']} ({q['site']})")
    r=vals.loc[q['comid']]
    for a in attrs:
        v=pd.to_numeric(r[a],errors='coerce') if a in r.index else None
        rows.append({'site':q['site'],'comid':q['comid'],'attribute':a,'value':None if v is None or pd.isna(v) or v==-9999 else float(v),
                     'units':meta.loc[a,'units'],'description':meta.loc[a,'description']})
res=pd.DataFrame(rows)
path=out('basin_attributes.csv'); res.to_csv(path,index=False)
complete({'output_file':str(path),'rows':len(res),'sites':[q['site'] for q in places],'comids':[q['comid'] for q in places],
          'lat':places[0]['lat'] if len(places)==1 else None,'lon':places[0]['lon'] if len(places)==1 else None,
          'attributes':attrs,'default_attribute_set':default,'missing_values':int(res.value.isna().sum()),
          'source':'USGS NLDI indexing + NHDPlus V2 derived catchment characteristics (pynhd.NLDI.get_characteristics)'})
