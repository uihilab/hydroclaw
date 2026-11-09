import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB','PROJ_DATA','GDAL_DATA'): os.environ.pop(k,None)
import json, re
import geopandas as gpd
from pygeohydro import WBD
from shapely.geometry import box, shape
p=inputs()
layer=str(p.get('layer') or 'huc12').lower()
if layer not in ('huc2','huc4','huc6','huc8','huc10','huc12'):
    fail(f'pygeohydro WBD serves hydrologic units huc2 to huc12, not {layer}; use geo.fetch.nhd_wbd@python:pynhd for NHDPlus HR flowline, catchment or waterbody')
digits=int(layer[3:]); huc=str(p['huc']).strip() if p.get('huc') else None
wbd=WBD(layer)
g=p.get('geometry')
if huc and g is None and p.get('bbox') is None:
    if not re.fullmatch(r'\d{2,12}',huc): fail(f'huc must be 2 to 12 digits, got {huc}')
    gdf=wbd.byids(layer,[huc[:digits]]) if len(huc)>=digits else wbd.bysql(f"{layer} LIKE '{huc}%'")
else:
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
    else:
        fail('fetch.geo.hydrography needs bbox, geometry or huc')
    gdf=wbd.bygeom(area,geo_crs=4326)
if gdf is None or gdf.empty: fail(f'WBD returned no {layer} units for the request')
gdf=gdf.to_crs(4326)
path=out(f'wbd_{layer}.geojson'); gdf.to_file(path,driver='GeoJSON')
complete({'output_file':str(path),'rows':len(gdf),'layer':layer,'huc':huc,'units_returned':sorted(gdf[layer].astype(str).tolist()) if layer in gdf else None,
 'crs':'EPSG:4326','bbox':[float(x) for x in gdf.total_bounds],'source':'USGS Watershed Boundary Dataset map service via pygeohydro.WBD'})
