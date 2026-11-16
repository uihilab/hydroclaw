# Glaciers of a basin from the Randolph Glacier Inventory (RGI 6.2): the RGI region files the
# basin's bounding box touches are read in the OGGM image (OGGM's own RGI copies), the outlines are
# intersected with the basin in an equal-area projection, and glaciers with at least min_overlap of
# their area inside and an area of at least min_area_km2 are kept.
# Inputs: basin (polygon GeoJSON/GPKG of the basin), or rgi_ids (list or comma-separated) to use
#         those glaciers instead; version (62), min_overlap (0.5), min_area_km2 (0.01).
# Output: glaciers.geojson (EPSG:4326; RGIId, area_km2, in_basin_fraction) and rgi_ids.csv.
import json
from pathlib import Path

import pandas as pd

IMAGE = __IMAGE__

p = inputs()
work = Path(out('rgi')).resolve()
work.mkdir(parents=True, exist_ok=True)

ids = p.get('rgi_ids')
if isinstance(ids, str):
    ids = [s.strip() for s in ids.split(',') if s.strip()]
if ids:
    # The study names its glaciers: use them as given.
    table = pd.DataFrame({'RGIId': ids})
    table.to_csv(work / 'rgi_ids.csv', index=False)
    complete({'output_file': str(work / 'rgi_ids.csv'), 'source': 'scope', 'n_glaciers': len(ids), 'rgi_ids': ids})
else:
    basin = p.get('basin') or p.get('file')
    if not basin:
        fail('give basin (a basin polygon file) or rgi_ids')
    import geopandas as gpd
    b = gpd.read_file(basin).to_crs(4326)
    b[['geometry']].to_file(work / 'basin.geojson', driver='GeoJSON')
    (work / 'inv.json').write_text(json.dumps({
        'version': str(p.get('version') or '62'),
        'min_overlap': float(p.get('min_overlap') or 0.5),
        'min_area_km2': float(p.get('min_area_km2') or 0.01),
    }))
    (work / 'inv.py').write_text(r'''
import json
import geopandas as gpd
from oggm import cfg, utils
cfg.initialize(logging_level='WARNING')
a = json.load(open('/work/inv.json'))
basin = gpd.read_file('/work/basin.geojson').to_crs(4326)
w, s, e, n = basin.total_bounds
# RGI 6 first-order regions, generous lon/lat boxes: only the regions the basin touches are read.
BOX = {'01': (-180, 51, -125, 72), '02': (-135, 35, -100, 61), '03': (-125, 74, -55, 84), '04': (-95, 58, -55, 75),
       '05': (-75, 59, -10, 84), '06': (-25, 63, -13, 67), '07': (10, 76, 35, 81), '08': (4, 58, 32, 72),
       '09': (35, 70, 160, 82), '10': (58, 45, 180, 78), '11': (-6, 40, 25, 50), '12': (32, 30, 55, 45),
       '13': (64, 30, 105, 47), '14': (64, 30, 81, 40), '15': (77, 26, 100, 32), '16': (-82, -25, 141, 20),
       '17': (-76, -56, -66, -17), '18': (166, -47, 176, -38), '19': (-180, -90, 180, -45)}
regions = [r for r, (x0, y0, x1, y1) in BOX.items() if not (e < x0 or w > x1 or n < y0 or s > y1)]
parts = []
for r in regions:
    g = gpd.read_file(utils.get_rgi_region_file(r, version=a['version']), bbox=(w, s, e, n))
    if len(g):
        parts.append(g)
if not parts:
    json.dump({'regions': regions, 'n': 0}, open('/work/inv_result.json', 'w'))
    raise SystemExit(0)
import pandas as pd
g = pd.concat(parts, ignore_index=True).to_crs(4326)
eq = '+proj=cea +datum=WGS84 +units=m'
ge, be = g.to_crs(eq), basin.to_crs(eq).geometry.unary_union
area = ge.geometry.area / 1e6
inside = ge.geometry.intersection(be).area / 1e6
g['area_km2'] = area.round(4)
g['in_basin_fraction'] = (inside / area).round(4)
keep = g[(g['in_basin_fraction'] >= a['min_overlap']) & (g['area_km2'] >= a['min_area_km2'])]
keep[[c for c in ['RGIId', 'Name', 'area_km2', 'in_basin_fraction', 'geometry'] if c in keep.columns]].to_file('/work/glaciers.geojson', driver='GeoJSON')
json.dump({'regions': regions, 'n': int(len(keep)), 'area_km2': float(keep['area_km2'].sum())}, open('/work/inv_result.json', 'w'))
''')
    run_container(IMAGE, ['python', '/work/inv.py'], workdir=str(work), network=True, timeout=3600)
    res = json.loads((work / 'inv_result.json').read_text())
    if not res['n']:
        fail(f"no RGI {p.get('version') or '62'} glaciers lie at least {float(p.get('min_overlap') or 0.5):.0%} inside the basin (regions checked: {', '.join(res['regions']) or 'none'})")
    gl = gpd.read_file(work / 'glaciers.geojson')
    gl[['RGIId']].to_csv(work / 'rgi_ids.csv', index=False)
    basin_km2 = float(b.to_crs('+proj=cea +datum=WGS84 +units=m').geometry.area.sum() / 1e6)
    complete({'output_file': str(work / 'glaciers.geojson'), 'ids_file': str(work / 'rgi_ids.csv'), 'source': f"RGI {p.get('version') or '62'}",
              'regions': res['regions'], 'n_glaciers': res['n'], 'glacier_area_km2': round(res['area_km2'], 3),
              'glacierized_fraction': round(res['area_km2'] / basin_km2, 4) if basin_km2 else None,
              'rgi_ids': gl['RGIId'].tolist()[:500]})
