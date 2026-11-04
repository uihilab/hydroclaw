#!/usr/bin/env python3
"""
hydro-fetch-groundwater/run.py

Groundwater levels and wells from open services, without authentication:
  USGS     Water Data OGC API (api.waterdata.usgs.gov): daily values of
           continuously recorded wells, and field readings of all wells
  CA DWR   California Natural Resources Agency open data: periodic
           groundwater-level measurements and stations
  GRACE    CSR RL06.3 mascons (download.csr.utexas.edu), subset to a box

Modes (set per capability in skill.json):
  levels   one well          -> <source>_<site>_gwl.csv   (date, <value>)
  area     wells in a bbox   -> <source>_gwl_area.csv     (site, date, <value>)
                                <source>_gw_sites.csv     (one row per well)
  sites    wells in a bbox   -> <source>_gw_sites.csv
  grid     GRACE mascons     -> csr_mascon_<box>.nc       (lwe_thickness, cm)

<value> is depth_to_water_ft for parameter 72019 (depth below land surface)
and gw_elevation_ft for 62610/62611 (elevation above the vertical datum).

Env vars (SKILL_PARAM_*): MODE, SOURCE (usgs | ca_dwr), SITE, BBOX
(west,south,east,north), START, END (YYYY-MM-DD), INTERVAL (daily | instant),
PARAMETER_CODE (default 72019), MIN_MEASUREMENTS (default 10), MAX_SITES
(default 200), AQUIFER (national aquifer code), PRODUCT (csr_mascon),
OUTPUT_DIR (default Data/raw).
"""
import csv
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

USGS = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections'
CNRA = 'https://data.cnra.ca.gov/api/3/action'
DWR_STATIONS = 'af157380-fb42-4abf-b72a-6f9f98868077'
DWR_MEASUREMENTS = 'bfa9f262-24a1-45bd-8dc8-138bc8107266'
CSR_DIR = 'https://download.csr.utexas.edu/outgoing/grace/RL0603_mascons/'
PAGE = 50000


def emit(obj):
    print(json.dumps(obj, default=str), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def param(name, default=''):
    return os.environ.get(f'SKILL_PARAM_{name}', default).strip()


def get(url, accept='application/json'):
    req = urllib.request.Request(url, headers={'User-Agent': 'HydroClaw/1.0', 'Accept': accept})
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        fail(f"HTTP {e.code} from {url.split('?')[0]}: {e.read().decode('utf-8', 'replace')[:300]}")
    except urllib.error.URLError as e:
        fail(f"Unreachable: {url.split('?')[0]} ({e.reason})")


def value_name(pcode):
    return 'depth_to_water_ft' if pcode == '72019' else 'gw_elevation_ft' if pcode in ('62610', '62611') else f'p{pcode}'


def to_float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_bbox(raw):
    if not raw:
        return None
    try:
        vals = json.loads(raw) if raw.startswith('[') else [float(x) for x in raw.split(',')]
        w, s, e, n = (float(x) for x in vals)
    except (ValueError, TypeError):
        fail(f"bbox must be west,south,east,north; got {raw}")
    if not (w < e and s < n):
        fail(f"bbox must be west,south,east,north with west < east and south < north; got {raw}")
    return w, s, e, n


# ---------------------------------------------------------------- USGS

def usgs_items(collection, query, keep_geometry=False):
    q = {**query, 'f': 'json', 'limit': PAGE, 'skipGeometry': 'false' if keep_geometry else 'true'}
    url = f"{USGS}/{collection}/items?" + urllib.parse.urlencode(q)
    out = []
    while url:
        page = json.loads(get(url, 'application/geo+json'))
        out.extend(page.get('features', []))
        url = next((l['href'] for l in page.get('links', []) if l.get('rel') == 'next'), None)
        if url:
            emit({"type": "progress", "message": f"{collection}: {len(out)} records so far"})
    return out


def usgs_site_id(site):
    return site if site.upper().startswith('USGS-') else f'USGS-{site}'


def time_query(start, end):
    return {'time': f"{start or '..'}/{end or '..'}"} if (start or end) else {}


def usgs_series(site_id, pcode, interval, start, end):
    """[(date, value)] for one well: daily means or field readings."""
    if interval == 'daily':
        feats = usgs_items('daily', {'monitoring_location_id': site_id, 'parameter_code': pcode, 'statistic_id': '00003',
                                     'properties': 'time,value', **time_query(start, end)})
    else:
        feats = usgs_items('field-measurements', {'monitoring_location_id': site_id, 'parameter_code': pcode,
                                                  'properties': 'time,value', **time_query(start, end)})
    rows = []
    for f in feats:
        p = f['properties']
        v = to_float(p.get('value'))
        if p.get('time') and v is not None:
            rows.append((p['time'][:10], v))
    return sorted(set(rows))


def usgs_sites(bbox, aquifer=''):
    feats = usgs_items('monitoring-locations', {'site_type_code': 'GW', 'bbox': ','.join(map(str, bbox))}, keep_geometry=True)
    sites = {}
    for f in feats:
        p = f['properties']
        if aquifer and p.get('national_aquifer_code') != aquifer:
            continue
        lon, lat = ((f.get('geometry') or {}).get('coordinates') or [None, None])[:2]
        sites[f['id']] = {'site': f['id'], 'name': p.get('monitoring_location_name'), 'lat': lat, 'lon': lon,
                          'altitude_ft': p.get('altitude'), 'well_depth_ft': p.get('well_constructed_depth'),
                          'hole_depth_ft': p.get('hole_constructed_depth'), 'aquifer_code': p.get('aquifer_code'),
                          'national_aquifer_code': p.get('national_aquifer_code'), 'aquifer_type': p.get('aquifer_type_code')}
    return sites


def usgs_area(bbox, pcode, interval, start, end, aquifer, max_sites):
    sites = usgs_sites(bbox, aquifer)
    if not sites:
        fail(f"No USGS groundwater sites in bbox {bbox}{' for aquifer ' + aquifer if aquifer else ''}")
    emit({"type": "progress", "message": f"{len(sites)} USGS wells in the box"})
    series = defaultdict(list)
    if interval == 'daily':
        meta = usgs_items('time-series-metadata', {'parameter_code': pcode, 'statistic_id': '00003',
                                                   'bbox': ','.join(map(str, bbox)), 'properties': 'monitoring_location_id'})
        ids = sorted({f['properties']['monitoring_location_id'] for f in meta} & set(sites))[:max_sites]
        for k, sid in enumerate(ids, 1):
            emit({"type": "progress", "message": f"daily values {k}/{len(ids)}: {sid}"})
            series[sid] = usgs_series(sid, pcode, 'daily', start, end)
    else:
        feats = usgs_items('field-measurements', {'parameter_code': pcode, 'bbox': ','.join(map(str, bbox)),
                                                  'properties': 'monitoring_location_id,time,value', **time_query(start, end)})
        for f in feats:
            p = f['properties']
            v = to_float(p.get('value'))
            if p.get('time') and v is not None and p.get('monitoring_location_id') in sites:
                series[p['monitoring_location_id']].append((p['time'][:10], v))
    return sites, {k: sorted(set(v)) for k, v in series.items()}


# ---------------------------------------------------------------- California DWR

def dwr_sql(sql):
    url = f"{CNRA}/datastore_search_sql?" + urllib.parse.urlencode({'sql': sql})
    body = json.loads(get(url))
    if not body.get('success'):
        fail(f"CNRA query failed: {body.get('error')}")
    return body['result']['records']


def sql_text(s):
    return "'" + str(s).replace("'", "''") + "'"


def dwr_stations(bbox):
    w, s, e, n = bbox
    recs = dwr_sql(f'SELECT site_code, well_name, latitude, longitude, gse, well_depth, well_use, basin_name, county_name '
                   f'FROM "{DWR_STATIONS}" WHERE latitude BETWEEN {s} AND {n} AND longitude BETWEEN {w} AND {e}')
    return {r['site_code']: {'site': r['site_code'], 'name': r.get('well_name'), 'lat': r.get('latitude'), 'lon': r.get('longitude'),
                             'altitude_ft': r.get('gse'), 'well_depth_ft': r.get('well_depth'), 'well_use': r.get('well_use'),
                             'basin': r.get('basin_name'), 'county': r.get('county_name')} for r in recs}


def dwr_measurements(codes, pcode, start, end):
    col = 'gse_gwe' if pcode == '72019' else 'gwe'
    series = defaultdict(list)
    codes = list(codes)
    for i in range(0, len(codes), 50):
        chunk = ', '.join(sql_text(c) for c in codes[i:i + 50])
        where = f'site_code IN ({chunk}) AND {col} IS NOT NULL'
        if start:
            where += f" AND msmt_date >= {sql_text(start)}"
        if end:
            where += f" AND msmt_date <= {sql_text(end + 'T23:59:59')}"
        for r in dwr_sql(f'SELECT site_code, msmt_date, {col} AS v FROM "{DWR_MEASUREMENTS}" WHERE {where}'):
            v = to_float(r.get('v'))
            if v is not None and r.get('msmt_date'):
                series[r['site_code']].append((r['msmt_date'][:10], v))
        emit({"type": "progress", "message": f"DWR measurements for {min(i + 50, len(codes))}/{len(codes)} wells"})
    return {k: sorted(set(v)) for k, v in series.items()}


# ---------------------------------------------------------------- outputs

def write_series(path, rows, vname):
    with open(path, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['date', vname])
        w.writerows(rows)


def write_sites(path, sites, series=None):
    cols = ['site', 'name', 'lat', 'lon', 'altitude_ft', 'well_depth_ft']
    extra = sorted({k for s in sites.values() for k in s} - set(cols))
    with open(path, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(cols + extra + (['n_readings', 'first', 'last'] if series is not None else []))
        for sid, s in sorted(sites.items()):
            row = [s.get(c) for c in cols + extra]
            if series is not None:
                rows = series.get(sid, [])
                row += [len(rows), rows[0][0] if rows else '', rows[-1][0] if rows else '']
            w.writerow(row)


def run_grid(bbox, start, end, out_dir):
    try:
        import xarray as xr
    except ImportError:
        fail("xarray is required for gridded products; it installs into HydroClaw's Python env on first use")
    listing = get(CSR_DIR, 'text/html').decode('utf-8', 'replace')
    names = sorted(set(re.findall(r'href="([^"]*all-corrections[^"]*\.nc)"', listing)))
    if not names:
        fail(f"No all-corrections mascon file listed at {CSR_DIR}")
    name = names[-1]
    cache = out_dir / name
    if not cache.exists():
        emit({"type": "progress", "message": f"Downloading {name} (several hundred MB, cached for later studies)"})
        tmp = cache.with_suffix('.part')
        req = urllib.request.Request(CSR_DIR + name, headers={'User-Agent': 'HydroClaw/1.0'})
        with urllib.request.urlopen(req, timeout=600) as resp, open(tmp, 'wb') as f:
            while True:
                chunk = resp.read(1 << 22)
                if not chunk:
                    break
                f.write(chunk)
        tmp.replace(cache)
    ds = xr.open_dataset(cache, decode_times=True)
    da = ds['lwe_thickness']
    lon = da['lon']
    if bbox:
        w, s, e, n = bbox
        if float(lon.max()) > 180:  # 0-360 longitudes
            w, e = w % 360, e % 360
        da = da.sel(lat=slice(s, n)) if float(da['lat'][0]) < float(da['lat'][-1]) else da.sel(lat=slice(n, s))
        da = da.sel(lon=slice(w, e))
    if start or end:
        da = da.sel(time=slice(start or None, end or None))
    if da.size == 0:
        fail("The box and period select no mascon cells")
    tag = '_'.join(f'{v:g}' for v in bbox) if bbox else 'global'
    out = out_dir / f'csr_mascon_{tag}.nc'
    da.to_dataset(name='lwe_thickness').to_netcdf(out)
    return {"file": str(out), "variable": "lwe_thickness", "units": da.attrs.get('units', 'cm'), "source_file": name,
            "n_months": int(da.sizes.get('time', 0)), "start": str(da['time'].values[0])[:10], "end": str(da['time'].values[-1])[:10]}


def main():
    emit({"type": "start", "message": "Groundwater fetch starting"})
    mode = param('MODE', 'levels')
    source = param('SOURCE', 'usgs')
    pcode = param('PARAMETER_CODE', '72019')
    interval = param('INTERVAL', 'daily' if mode == 'levels' else 'instant')
    start, end = param('START'), param('END')
    out_dir = Path(param('OUTPUT_DIR', 'Data/raw'))
    out_dir.mkdir(parents=True, exist_ok=True)
    vname = value_name(pcode)

    if mode == 'grid':
        result = run_grid(parse_bbox(param('BBOX')), start, end, out_dir)
        result.update(type="complete", output_file=result['file'], product='csr_mascon')
        emit(result)
        return

    if source == 'ngwmn':
        fail("NGWMN levels are retrieved with R dataRetrieval::readNGWMNlevels (method fetch.ngwmn), not by this skill")
    if source not in ('usgs', 'ca_dwr'):
        fail(f"source must be usgs or ca_dwr, got {source}")

    if mode == 'levels':
        site = param('SITE')
        if not site:
            fail("site is required")
        if source == 'usgs':
            sid = usgs_site_id(site)
            rows = usgs_series(sid, pcode, interval, start, end)
            if not rows and interval == 'daily':
                emit({"type": "progress", "message": "No daily values; using field readings"})
                interval = 'instant'
                rows = usgs_series(sid, pcode, interval, start, end)
        else:
            sid = site
            rows = dwr_measurements([site], pcode, start, end).get(site, [])
            interval = 'instant'
        if not rows:
            fail(f"No {vname} values for {sid} in {start or 'record start'} to {end or 'record end'}")
        out = out_dir / f"{source}_{re.sub(r'[^A-Za-z0-9]+', '_', sid)}_gwl.csv"
        write_series(out, rows, vname)
        emit({"type": "complete", "output_file": str(out), "site": sid, "source": source, "parameter_code": pcode,
              "value_col": vname, "interval": interval, "n": len(rows), "start": rows[0][0], "end": rows[-1][0]})
        return

    bbox = parse_bbox(param('BBOX'))
    if not bbox:
        fail("bbox is required for wells in an area")
    if mode == 'sites':
        sites = usgs_sites(bbox, param('AQUIFER')) if source == 'usgs' else dwr_stations(bbox)
        if not sites:
            fail(f"No {source} wells in bbox {bbox}")
        out = out_dir / f"{source}_gw_sites.csv"
        write_sites(out, sites)
        emit({"type": "complete", "output_file": str(out), "source": source, "n_sites": len(sites)})
        return

    if mode != 'area':
        fail(f"mode must be levels, area, sites or grid, got {mode}")
    min_n = int(param('MIN_MEASUREMENTS', '10') or 10)
    max_sites = int(param('MAX_SITES', '200') or 200)
    if source == 'usgs':
        sites, series = usgs_area(bbox, pcode, interval, start, end, param('AQUIFER'), max_sites)
    else:
        sites = dwr_stations(bbox)
        if not sites:
            fail(f"No DWR wells in bbox {bbox}")
        codes = sorted(sites)[:max_sites]
        series = dwr_measurements(codes, pcode, start, end)
        interval = 'instant'
    kept = {k: v for k, v in series.items() if len(v) >= min_n}
    if not kept:
        fail(f"No well in the box has {min_n} or more {vname} readings in the period ({len(series)} wells have some)")
    out = out_dir / f"{source}_gwl_area.csv"
    with open(out, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['site', 'date', vname])
        for sid in sorted(kept):
            w.writerows([sid, d, v] for d, v in kept[sid])
    sites_out = out_dir / f"{source}_gw_sites.csv"
    write_sites(sites_out, {k: sites[k] for k in kept if k in sites}, kept)
    n = sum(len(v) for v in kept.values())
    emit({"type": "complete", "output_file": str(out), "sites_file": str(sites_out), "source": source, "parameter_code": pcode,
          "value_col": vname, "interval": interval, "n_sites": len(kept), "n_sites_in_box": len(sites), "n_readings": n,
          "start": min(v[0][0] for v in kept.values()), "end": max(v[-1][0] for v in kept.values())})


if __name__ == '__main__':
    main()
