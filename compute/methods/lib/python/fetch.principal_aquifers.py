import os
# Use the PROJ/GDAL data bundled with the venv's pyogrio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import geopandas as gpd
from shapely.geometry import box
p=inputs()
if (p.get('layer') or 'principal_aquifers')!='principal_aquifers': fail(f"fetch.principal_aquifers serves layer principal_aquifers, not {p.get('layer')}")
b=p.get('bbox')
if b is None: fail('fetch.hydrogeology needs bbox')
b=[float(x) for x in (b.split(',') if isinstance(b,str) else b)]
# USGS (2003) Principal Aquifers of the 48 conterminous United States, Hawaii, Puerto Rico and the U.S. Virgin Islands.
URL='https://water.usgs.gov/GIS/dsdl/aquifers_us.zip'
aq=gpd.read_file(URL)
if aq.crs is None: fail('Principal aquifers shapefile has no CRS')
aq=gpd.clip(aq.to_crs(4326),box(*b))
if aq.empty: fail(f'No principal aquifer polygons intersect bbox {b}')
path=out('principal_aquifers.geojson'); aq.to_file(path,driver='GeoJSON')
names=[c for c in aq.columns if c.upper()=='AQ_NAME']
complete({'output_file':str(path),'rows':len(aq),'bbox':b,'crs':'EPSG:4326','layer':'principal_aquifers',
 'aquifers':sorted(aq[names[0]].astype(str).unique().tolist()) if names else None,'source':URL+' (USGS 2003, read with geopandas.read_file)'})
