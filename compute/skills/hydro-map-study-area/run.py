#!/usr/bin/env python3
"""
hydro-map-study-area/run.py
Map of a study's places from its scope (workflow_brief.json): USGS gages
with their drainage basins (NLDI), NOAA tide stations (CO-OPS metadata),
domains with a bounding box or point, and the study area. Coastline, states
and rivers come from Natural Earth (cartopy); an inset locates the area.

Writes study_map.png and places.csv (id, kind, name, lat, lon, basin area),
the table the manuscript's study-area section is written from.

Params: output_dir (default Analysis/study/study_map), display_units
"""
import csv
import json
import os
import sys
from pathlib import Path

import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
import hydroclaw  # noqa: E402  (figure rules on save)
from hydroclaw import emit, complete, fail  # noqa: E402
from hydro_style import apply_publication_style, dress_map, finalize_figure, PALETTE  # noqa: E402
from units import system  # noqa: E402

NLDI = 'https://api.water.usgs.gov/nldi/linked-data/nwissite'
COOPS = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations'


def get(url, **kw):
    r = requests.get(url, timeout=60, **kw)
    r.raise_for_status()
    return r.json()


def gage(site):
    f = get(f"{NLDI}/USGS-{site}")['features'][0]
    lon, lat = f['geometry']['coordinates'][:2]
    place = {'id': site, 'kind': 'USGS gage', 'name': f['properties'].get('name') or site, 'lat': lat, 'lon': lon, 'basin_km2': None}
    try:
        basin = get(f"{NLDI}/USGS-{site}/basin", params={'simplified': 'true', 'splitCatchment': 'false'})
        place['basin'] = [ft['geometry'] for ft in basin.get('features', [])]
    except Exception as e:
        emit(type='progress', message=f"No basin for {site}: {e}")
    return place


def tide_station(sid):
    s = get(f"{COOPS}/{sid}.json")['stations'][0]
    return {'id': sid, 'kind': 'NOAA tide station', 'name': s.get('name') or sid, 'lat': float(s['lat']), 'lon': float(s['lng']), 'basin_km2': None}


def rings(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates'][0]]
    if geom['type'] == 'MultiPolygon':
        return [p[0] for p in geom['coordinates']]
    return []


def ring_area_km2(ring):
    """Spherical area of a lon/lat ring (km²), for the places table."""
    import math
    r = 6371.0088
    a = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        a += math.radians(x2 - x1) * (2 + math.sin(math.radians(y1)) + math.sin(math.radians(y2)))
    return abs(a) * r * r / 2


def main():
    brief = json.loads(Path('workflow_brief.json').read_text(encoding='utf-8'))
    scope = brief.get('scope') or {}
    area = scope.get('studyArea') or {}
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR') or 'Analysis/study/study_map')
    out_dir.mkdir(parents=True, exist_ok=True)

    places = []
    sites = area.get('sites') or ([area['site']] if area.get('site') else [])
    for s in sites:
        try:
            places.append(gage(s))
        except Exception as e:
            emit(type='progress', message=f"USGS {s} not located: {e}")
    for sid in area.get('stations') or []:
        if str(sid).isdigit() and len(str(sid)) == 7:
            try:
                places.append(tide_station(str(sid)))
            except Exception as e:
                emit(type='progress', message=f"Station {sid} not located: {e}")
    listed = {str(s) for s in sites}
    for d in scope.get('domains') or []:
        # a domain that is a gage ({id, site}) is located like the study's gages
        if d.get('lat') is None and d.get('site') and str(d['site']) not in listed:
            try:
                places.append(gage(d['site']))
                listed.add(str(d['site']))
            except Exception as e:
                emit(type='progress', message=f"USGS {d['site']} not located: {e}")
            continue
        if d.get('lat') is not None:
            places.append({'id': d['id'], 'kind': 'place', 'name': d.get('name') or d['id'], 'lat': d['lat'], 'lon': d['lon'], 'basin_km2': None})
        elif d.get('bbox'):
            b = d['bbox']
            places.append({'id': d['id'], 'kind': 'domain', 'name': d.get('name') or d['id'], 'lat': (b['south'] + b['north']) / 2, 'lon': (b['west'] + b['east']) / 2,
                           'basin_km2': None, 'basin': [{'type': 'Polygon', 'coordinates': [[[b['west'], b['south']], [b['east'], b['south']], [b['east'], b['north']], [b['west'], b['north']], [b['west'], b['south']]]]}]})
    if not places and area.get('lat') is not None:
        places.append({'id': 'study', 'kind': 'study area', 'name': area.get('name') or 'Study area', 'lat': area['lat'], 'lon': area['lon'], 'basin_km2': None})
    if not places:
        fail('The scope has no places to map (gages, tide stations, domains or a study area point)')

    for p in places:
        if p.get('basin'):
            p['basin_km2'] = round(sum(ring_area_km2(r) for g in p['basin'] for r in rings(g)), 1)

    xs = [p['lon'] for p in places] + [c[0] for p in places for g in p.get('basin') or [] for r in rings(g) for c in r]
    ys = [p['lat'] for p in places] + [c[1] for p in places for g in p.get('basin') or [] for r in rings(g) for c in r]
    pad = max(0.5, 0.08 * max(max(xs) - min(xs), max(ys) - min(ys)))
    extent = [min(xs) - pad, max(xs) + pad, min(ys) - pad, max(ys) + pad]

    import matplotlib.pyplot as plt
    apply_publication_style(font_size=12, axes_linewidth=1.2)
    colors = {'USGS gage': PALETTE['blue_main'], 'NOAA tide station': PALETTE['red_strong']}
    markers = {'USGS gage': 'o', 'NOAA tide station': '^'}
    width = 10
    height = max(4.5, min(9, width * (extent[3] - extent[2]) / (extent[1] - extent[0]) + 1))
    try:
        import cartopy.crs as ccrs
        import cartopy.feature as cfeature
        # The map, and beside it the locator and the legend, so neither covers data.
        fig = plt.figure(figsize=(width + 2.8, height))
        grid = fig.add_gridspec(2, 2, width_ratios=[width, 2.6], height_ratios=[1, 1.2], wspace=0.04)
        ax = fig.add_subplot(grid[:, 0], projection=ccrs.PlateCarree())
        ax.set_extent(extent, crs=ccrs.PlateCarree())
        ax.add_feature(cfeature.LAND.with_scale('50m'), facecolor='#f2efe9')
        ax.add_feature(cfeature.OCEAN.with_scale('50m'), facecolor='#dfeaf3')
        ax.add_feature(cfeature.COASTLINE.with_scale('50m'), linewidth=0.6)
        ax.add_feature(cfeature.STATES.with_scale('50m'), linewidth=0.4, edgecolor='#888888')
        ax.add_feature(cfeature.RIVERS.with_scale('50m'), linewidth=0.5, edgecolor='#6b9bc3')
        # gridlines, scale bar and north arrow; the legend goes in the key panel beside the map
        dress_map(ax, legend=None)
        transform = {'transform': ccrs.PlateCarree()}
        mapped = 'cartopy'
    except Exception as e:
        emit(type='progress', message=f"cartopy unavailable ({e}); drawing without a basemap")
        fig, ax = plt.subplots(figsize=(width, height))
        ax.set_xlim(extent[0], extent[1])
        ax.set_ylim(extent[2], extent[3])
        ax.set_xlabel('Longitude (°)')
        ax.set_ylabel('Latitude (°)')
        ax.set_aspect('equal')
        transform = {}
        mapped = 'plain'

    for p in places:
        for g in p.get('basin') or []:
            for r in rings(g):
                ax.fill([c[0] for c in r], [c[1] for c in r], facecolor=PALETTE['blue_main'], alpha=0.12, edgecolor=PALETTE['blue_main'], linewidth=0.8, **transform)
    for kind in ('USGS gage', 'NOAA tide station', 'place', 'domain', 'study area'):
        ps = [p for p in places if p['kind'] == kind]
        if ps:
            ax.scatter([p['lon'] for p in ps], [p['lat'] for p in ps], marker=markers.get(kind, 's'), s=70, color=colors.get(kind, PALETTE['green_3']),
                       edgecolor='black', linewidth=0.6, zorder=5, label=kind, **transform)
    # Labels: the id beside each point, stacked where points sit close together
    # (the map is in lon/lat, so data coordinates work with or without cartopy).
    near_x, near_y = 0.06 * (extent[1] - extent[0]), 0.035 * (extent[3] - extent[2])
    done = []
    for p in sorted(places, key=lambda x: (x['lat'], x['lon'])):
        n = sum(1 for q in done if abs(q['lon'] - p['lon']) < near_x and abs(q['lat'] - p['lat']) < near_y)
        ax.annotate(p['id'], (p['lon'], p['lat']), xytext=(7, 4 + 12 * n), textcoords='offset points', fontsize=9, zorder=6)
        done.append(p)
    if mapped == 'cartopy':
        key = fig.add_subplot(grid[1, 1])
        key.set_axis_off()
        key.legend(*ax.get_legend_handles_labels(), loc='upper left', frameon=False, fontsize=10)
    else:
        ax.legend(loc='lower left', frameon=True, fontsize=9)

    if mapped == 'cartopy':
        try:
            us = -125 <= extent[0] and extent[1] <= -66 and 24 <= extent[2] and extent[3] <= 50
            inset = fig.add_subplot(grid[0, 1], projection=ccrs.PlateCarree())
            inset.set_extent([-125, -66, 24, 50] if us else [-180, 180, -60, 80], crs=ccrs.PlateCarree())
            inset.add_feature(cfeature.LAND.with_scale('110m'), facecolor='#f2efe9')
            inset.add_feature(cfeature.OCEAN.with_scale('110m'), facecolor='#dfeaf3')
            inset.add_feature(cfeature.COASTLINE.with_scale('110m'), linewidth=0.4)
            if us:
                inset.add_feature(cfeature.STATES.with_scale('110m'), linewidth=0.2, edgecolor='#888888')
            inset.plot([extent[0], extent[1], extent[1], extent[0], extent[0]], [extent[2], extent[2], extent[3], extent[3], extent[2]],
                       color=PALETTE['red_strong'], linewidth=1.2, transform=ccrs.PlateCarree())
        except Exception as e:
            emit(type='progress', message=f"No locator inset: {e}")

    fig_path = out_dir / 'study_map.png'
    finalize_figure(fig, fig_path, pad=0.5, bbox_inches='tight')
    table = out_dir / 'places.csv'
    area_label = 'basin_mi2' if system() == 'us' else 'basin_km2'
    shown = lambda a: None if a is None else round(a * 0.386102159, 1) if system() == 'us' else a  # noqa: E731
    with open(table, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['id', 'kind', 'name', 'lat', 'lon', area_label])
        for p in places:
            w.writerow([p['id'], p['kind'], p['name'], round(p['lat'], 5), round(p['lon'], 5), '' if p['basin_km2'] is None else shown(p['basin_km2'])])
    complete({
        'output_file': str(fig_path).replace('\\', '/'), 'outputs': [str(fig_path).replace('\\', '/'), str(table).replace('\\', '/')],
        'places': [{k: v for k, v in p.items() if k != 'basin'} for p in places], 'basemap': mapped,
        'tables': [{'name': 'Study places', 'columns': ['id', 'kind', 'name', 'lat', 'lon', area_label],
                    'rows': [[p['id'], p['kind'], p['name'], round(p['lat'], 4), round(p['lon'], 4), shown(p['basin_km2'])] for p in places]}],
    })


if __name__ == '__main__':
    try:
        main()
    except hydroclaw._Done:
        pass
