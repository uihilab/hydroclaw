import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import json, re
import geopandas as gpd
from pynhd import NHDPlusHR
from shapely.geometry import box, shape
p=inputs()
layer=str(p.get('layer') or 'flowline').lower()
if layer not in ('flowline','catchment','waterbody','huc12'):
    fail(f'pynhd NHDPlusHR serves flowline, catchment, waterbody and huc12, not {layer}; use geo.fetch.nhd_wbd@python:pygeohydro for WBD hydrologic units')
huc=str(p['huc']).strip() if p.get('huc') else None
g=p.get('geometry')
if g:
    s=str(g).strip() if not isinstance(g,dict) else json.dumps(g)
    if s.startswith('{'):
        d=json.loads(s); feats=d['features'] if 'features' in d else [d.get('geometry',d)]
        area=gpd.GeoSeries([shape(f.get('geometry',f)) for f in feats],crs=4326)
    else:
        area=gpd.read_file(s).geometry
        if area.crs is None: area=area.set_crs(4326)
    area=area.to_crs(4326).union_all()
elif p.get('bbox') is not None:
    b=p['bbox']; b=[float(x) for x in (b.split(',') if isinstance(b,str) else b)]
    area=box(*b)
elif huc:
    if not re.fullmatch(r'\d{2,12}',huc): fail(f'huc must be 2 to 12 digits, got {huc}')
    units=NHDPlusHR('huc12').bysql(f"HUC12 LIKE '{huc}%'")
    if units is None or units.empty: fail(f'No NHDPlus HR HUC12 units found under HUC {huc}')
    area=units.to_crs(4326).union_all()
else:
    fail('fetch.geo.hydrography needs bbox, geometry or huc')
gdf=NHDPlusHR(layer).bygeom(area,geo_crs=4326)
if gdf is None or gdf.empty: fail(f'NHDPlus HR returned no {layer} features for the area')
gdf=gdf.to_crs(4326)
path=out(f'nhdplushr_{layer}.geojson'); gdf.to_file(path,driver='GeoJSON')
complete({'output_file':str(path),'rows':len(gdf),'layer':layer,'huc':huc,'crs':'EPSG:4326','bbox':[float(x) for x in gdf.total_bounds],
 'geometry_type':sorted(set(gdf.geom_type)),'source':'USGS NHDPlus High Resolution map service via pynhd.NHDPlusHR'})
