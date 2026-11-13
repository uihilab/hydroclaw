import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import json
import geopandas as gpd
from shapely.geometry import box, Point
# The study area and sites of the confirmed scope as GeoJSON (WGS84): the area from a bbox, a
# WBD HUC or a polygon; the sites from lat/lon or a list of {site, lat, lon}.
p = inputs()


def bbox(b):
    if isinstance(b, dict):
        return [float(b[k]) for k in ('west', 'south', 'east', 'north')]
    if isinstance(b, str):
        b = b.strip('[] ').split(',')
    return [float(x) for x in b]


area = None
if p.get('geometry'):
    g = p['geometry']
    area = gpd.read_file(g if isinstance(g, str) and not g.lstrip().startswith('{') else json.dumps(g) if isinstance(g, dict) else g)
elif p.get('bbox'):
    area = gpd.GeoDataFrame({'name': ['study area']}, geometry=[box(*bbox(p['bbox']))], crs=4326)
elif p.get('huc'):
    from pygeohydro import WBD
    h = str(p['huc'])
    level = f'huc{len(h)}'
    area = WBD(level).byids(level, [h])
pts = []
for s in (p.get('sites') or []):
    if isinstance(s, dict) and s.get('lat') is not None:
        pts.append((str(s.get('site', len(pts))), float(s['lon']), float(s['lat'])))
if not pts and p.get('lat') is not None and p.get('lon') is not None:
    pts.append((str(p.get('site') or 'site'), float(p['lon']), float(p['lat'])))
if area is None and not pts:
    fail('scope.geometry needs a bbox, huc or geometry for the area, or lat and lon for a site')
res = {}
if area is not None:
    area = area.to_crs(4326)
    ap = out('study_area.geojson')
    area.to_file(ap, driver='GeoJSON')
    res.update(output_file=str(ap), area_km2=round(float(area.to_crs(5070).area.sum() / 1e6), 2), bounds=[round(float(x), 5) for x in area.total_bounds])
if pts:
    sp = out('study_sites.geojson')
    gpd.GeoDataFrame({'site': [s for s, _, _ in pts]}, geometry=[Point(x, y) for _, x, y in pts], crs=4326).to_file(sp, driver='GeoJSON')
    res['sites_file'] = str(sp)
    res.setdefault('output_file', str(sp))
complete({**res, 'sites': len(pts)})
