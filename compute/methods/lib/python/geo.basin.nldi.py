import os
# Use the PROJ/GDAL data bundled with the venv's rasterio/pyproj, not a system install's.
for k in ('PROJ_LIB', 'PROJ_DATA', 'GDAL_DATA'): os.environ.pop(k, None)
import json
import pandas as pd
from pynhd import NLDI
# Upstream basin of a USGS gage (or of the NHDPlus flowline at a point) from the NLDI: the
# NHDPlus V2 catchments upstream of the gage, aggregated to one polygon; area on EPSG:5070.
p = inputs()
site = str(p.get('site') or '').strip().upper().replace('USGS-', '')
nldi = NLDI()
if site:
    basin = nldi.get_basins(site, split_catchment=bool(p.get('split_catchment', False)))
    outlet = {'site': site}
else:
    if p.get('lat') is None or p.get('lon') is None:
        fail('geo.basin.delineate needs a USGS site, or lat and lon')
    lon, lat = float(p['lon']), float(p['lat'])
    # NHDPlus V2 catchment that contains the point; its featureid is the flowline COMID
    from pynhd import WaterData
    from shapely.geometry import Point
    c = WaterData('catchmentsp').bygeom(Point(lon, lat), 4326)
    if c is None or c.empty:
        fail(f'no NHDPlus catchment contains ({lon}, {lat})')
    comid = str(int(c['featureid'].iloc[0]))
    basin = nldi.get_basins(comid, fsource='comid')
    outlet = {'comid': comid, 'lat': lat, 'lon': lon}
if basin is None or basin.empty:
    fail(f'the NLDI returned no basin for {outlet}')
basin = basin.reset_index().to_crs(4326)
area = float(basin.to_crs(5070).area.sum() / 1e6)
row = {**outlet, 'area_km2': round(area, 3)}
if site:
    # The gage's published drainage area (NWIS site file), the check the capability asks for.
    try:
        import pygeohydro
        info = pygeohydro.NWIS().get_info({'site': site}, expanded=True)
        da = pd.to_numeric(info['drain_area_va'], errors='coerce').dropna()
        if len(da):
            row['usgs_drainage_area_km2'] = round(float(da.iloc[0]) * 2.589988, 3)
            row['difference_pct'] = round(100 * (area - row['usgs_drainage_area_km2']) / row['usgs_drainage_area_km2'], 2)
    except Exception as e:
        row['usgs_drainage_area_note'] = f'NWIS site file not read: {type(e).__name__}'
gj = out('basin.geojson')
basin.to_file(gj, driver='GeoJSON')
attrs = out('basin_attributes.csv')
pd.DataFrame([row]).to_csv(attrs, index=False)
complete({'output_file': str(gj), 'attributes_file': str(attrs), 'source': 'USGS NLDI via pynhd.NLDI.get_basins', **row})
