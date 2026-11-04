#!/usr/bin/env python3
"""
hydro-fetch-usgs/run.py
USGS daily mean discharge and annual peaks from the USGS Water Data OGC API
(https://api.waterdata.usgs.gov/ogcapi/v1), the replacement for the legacy
NWIS waterservices endpoints.

Env params:
  SKILL_PARAM_SITE            USGS site number (required except for sites), e.g. 01646500
  SKILL_PARAM_PRODUCT         daily | peaks | both | sites (default daily)
  SKILL_PARAM_BBOX            sites: west,south,east,north (decimal degrees)
  SKILL_PARAM_MIN_YEARS       sites: keep gages with at least this many years of daily values (default 0)
  SKILL_PARAM_START           YYYY-MM-DD, daily only (default: start of record)
  SKILL_PARAM_END             YYYY-MM-DD, daily only (default: end of record)
  SKILL_PARAM_PARAMETER_CODE  default 00060 (discharge, ft3/s)
  SKILL_PARAM_OUTPUT_DIR      default Data/raw
  SKILL_PARAM_CHECK_ONLY      true: report record coverage for the period without downloading
"""
import os
import sys
import json
import csv
import urllib.request
import urllib.parse
import urllib.error
from pathlib import Path
from datetime import date, timedelta

API = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections'
PAGE_LIMIT = 50000


def emit(obj):
    print(json.dumps(obj), flush=True)


def fail(msg):
    emit({"type": "error", "message": msg})
    sys.exit(1)


def get_json(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'HydroClaw/1.0', 'Accept': 'application/geo+json'})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')[:300]
        fail(f"USGS API error {e.code} for {url.split('?')[0]}: {body}")
    except urllib.error.URLError as e:
        fail(f"USGS API unreachable: {e.reason}")


def fetch_items(collection, query):
    """All features of a collection query, following rel=next links."""
    url = f"{API}/{collection}/items?" + urllib.parse.urlencode({**query, 'f': 'json', 'limit': PAGE_LIMIT, 'skipGeometry': 'true'})
    features = []
    while url:
        page = get_json(url)
        features.extend(f['properties'] for f in page.get('features', []))
        url = next((l['href'] for l in page.get('links', []) if l.get('rel') == 'next'), None)
        if url:
            emit({"type": "progress", "message": f"{collection}: {len(features)} records so far"})
    return features


def site_metadata(site_id):
    feature = get_json(f"{API}/monitoring-locations/items/{site_id}?f=json")
    props = feature.get('properties', {})
    coords = (feature.get('geometry') or {}).get('coordinates') or [None, None]
    area_mi2 = props.get('contributing_drainage_area') or props.get('drainage_area')
    return {
        "name": props.get('monitoring_location_name'),
        "lat": coords[1],
        "lon": coords[0],
        "state": props.get('state_name'),
        "huc": props.get('hydrologic_unit_code'),
        "drainage_area_mi2": area_mi2,
        "drainage_area_km2": round(area_mi2 * 2.589988110336, 1) if area_mi2 else None,
        "drainage_area_type": 'contributing' if props.get('contributing_drainage_area') else 'total',
    }


def to_float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def qualifier_str(q):
    if q is None:
        return ''
    return ' '.join(q) if isinstance(q, list) else str(q)


def fetch_daily(site_id, pcode, start, end, out_dir, site):
    time_range = f"{start or '..'}/{end or '..'}"
    emit({"type": "progress", "message": f"Fetching daily means for {site_id} ({time_range})"})
    query = {'monitoring_location_id': site_id, 'parameter_code': pcode, 'statistic_id': '00003',
             'properties': 'time,value,qualifier,approval_status'}
    if start or end:  # the API rejects a fully open '../..' interval
        query['time'] = time_range
    items = fetch_items('daily', query)
    by_day = {}
    for it in items:
        v = to_float(it.get('value'))
        if it.get('time') and v is not None:
            by_day[it['time'][:10]] = (v, qualifier_str(it.get('qualifier')), it.get('approval_status') or '')
    if not by_day:
        fail(f"No daily values for {site_id} parameter {pcode} in {time_range}. Check the site number and period.")

    days = sorted(by_day)
    out_csv = out_dir / f"usgs_{site}_daily.csv"
    with open(out_csv, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['date', 'flow_cfs', 'qualifier', 'approval_status'])
        for d in days:
            v, q, a = by_day[d]
            w.writerow([d, v, q, a])

    first, last = date.fromisoformat(days[0]), date.fromisoformat(days[-1])
    span = (last - first).days + 1
    approved = sum(1 for d in days if by_day[d][2] == 'Approved')
    return {
        "file": str(out_csv), "start": days[0], "end": days[-1], "n_days": len(days),
        "missing_days": span - len(days), "completeness": round(len(days) / span, 4),
        "fraction_approved": round(approved / len(days), 4),
        "record_years": round(span / 365.25, 1),
    }


def record_span(site_id, pcode, product):
    """(begin, end) dates of the daily-mean or annual-peak series from time-series metadata."""
    items = fetch_items('time-series-metadata', {'monitoring_location_id': site_id, 'parameter_code': pcode})
    want = 'Daily' if product == 'daily' else 'Water Year'
    for it in items:
        if it.get('computation_period_identifier') == want and (product != 'daily' or it.get('statistic_id') == '00003'):
            return (it.get('begin') or '')[:10], (it.get('end') or '')[:10]
    return None


def coverage(site_id, pcode, product, start, end):
    span = record_span(site_id, pcode, product)
    label = 'daily discharge' if product == 'daily' else 'annual peaks'
    if not span:
        return {"product": product, "status": "unavailable", "detail": f"no {label} record for {site_id}"}
    begin, finish = span
    lo, hi = max(begin, start or begin), min(finish, end or finish)
    if lo > hi:
        return {"product": product, "status": "unavailable", "record_start": begin, "record_end": finish,
                "detail": f"{label} record is {begin} to {finish}, outside the requested period"}
    years = (date.fromisoformat(hi) - date.fromisoformat(lo)).days / 365.25
    full = lo == (start or begin) and hi == (end or finish)
    return {"product": product, "status": "available" if full else "partial", "record_start": begin, "record_end": finish,
            "overlap_start": lo, "overlap_end": hi, "overlap_years": round(years, 1),
            "detail": f"{label} {lo} to {hi} ({years:.1f} years)" + ("" if full else f"; record is {begin} to {finish}")}


def fetch_peaks(site_id, pcode, out_dir, site, start='', end=''):
    emit({"type": "progress", "message": f"Fetching annual peaks for {site_id}"})
    items = fetch_items('peaks', {'monitoring_location_id': site_id, 'parameter_code': pcode})
    by_wy = {}
    for it in items:
        v = to_float(it.get('value'))
        wy = it.get('water_year')
        if v is None or wy is None:
            continue
        d = (it.get('time') or '')[:10]
        if (start and d and d < start) or (end and d and d > end):
            continue
        if wy not in by_wy or v > by_wy[wy][0]:
            by_wy[wy] = (v, (it.get('time') or '')[:10], qualifier_str(it.get('qualifier')))
    if not by_wy:
        fail(f"No annual peaks for {site_id} parameter {pcode}.")

    out_csv = out_dir / f"usgs_{site}_peaks.csv"
    with open(out_csv, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['date', 'water_year', 'flow_cfs', 'qualifier'])
        for wy in sorted(by_wy):
            v, d, q = by_wy[wy]
            w.writerow([d or f"{wy}-09-30", wy, v, q])

    years = sorted(by_wy)
    qualified = {wy: by_wy[wy][2] for wy in years if by_wy[wy][2]}
    return {
        "file": str(out_csv), "n_peaks": len(years), "water_years": [years[0], years[-1]],
        "missing_water_years": [y for y in range(years[0], years[-1] + 1) if y not in by_wy],
        "qualified_peaks": qualified,
    }


def find_gages(raw_bbox, pcode, min_years, out_dir):
    """Stream gages in a box with their drainage area and the span of their daily record, longest first."""
    try:
        vals = json.loads(raw_bbox) if raw_bbox.startswith('[') else [float(x) for x in raw_bbox.split(',')]
        w, s, e, n = (float(x) for x in vals)
    except (ValueError, TypeError):
        fail(f"bbox must be west,south,east,north; got '{raw_bbox}'")
    if not (w < e and s < n):
        fail(f"bbox must have west < east and south < north; got '{raw_bbox}'")
    box = f"{w},{s},{e},{n}"
    url = f"{API}/monitoring-locations/items?" + urllib.parse.urlencode(
        {'site_type_code': 'ST', 'bbox': box, 'f': 'json', 'limit': PAGE_LIMIT})
    gages = {}
    while url:
        page = get_json(url)
        for f in page.get('features', []):
            p = f.get('properties', {})
            lon, lat = ((f.get('geometry') or {}).get('coordinates') or [None, None])[:2]
            area = p.get('contributing_drainage_area') or p.get('drainage_area')
            gages[f['id']] = {'site': f['id'].removeprefix('USGS-'), 'name': p.get('monitoring_location_name'), 'lat': lat, 'lon': lon,
                              'drainage_area_km2': round(area * 2.589988110336, 1) if area else None, 'state': p.get('state_name')}
        url = next((l['href'] for l in page.get('links', []) if l.get('rel') == 'next'), None)
    for it in fetch_items('time-series-metadata', {'parameter_code': pcode, 'statistic_id': '00003', 'bbox': box}):
        g = gages.get(it.get('monitoring_location_id'))
        if g and it.get('computation_period_identifier') == 'Daily':
            g['daily_start'], g['daily_end'] = (it.get('begin') or '')[:10], (it.get('end') or '')[:10]
            if g['daily_start'] and g['daily_end']:
                g['daily_years'] = round((date.fromisoformat(g['daily_end']) - date.fromisoformat(g['daily_start'])).days / 365.25, 1)
    rows = sorted((g for g in gages.values() if g.get('daily_years', 0) >= min_years), key=lambda g: -g.get('daily_years', 0))
    if not rows:
        fail(f"No USGS stream gage in {box} has {min_years} or more years of daily values for parameter {pcode} ({len(gages)} gages in the box)")
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / 'usgs_stream_gages.csv'
    cols = ['site', 'name', 'lat', 'lon', 'drainage_area_km2', 'daily_start', 'daily_end', 'daily_years', 'state']
    with open(out, 'w', newline='') as fh:
        wr = csv.writer(fh)
        wr.writerow(cols)
        wr.writerows([g.get(c) for c in cols] for g in rows)
    return {"type": "complete", "output_file": str(out), "bbox": box, "parameter_code": pcode, "n_gages": len(rows),
            "n_in_box": len(gages), "gages": rows[:15],
            "note": "Sorted by length of the daily record; pass one site to set_scope."}


def main():
    emit({"type": "start", "message": "USGS fetch starting"})
    site = os.environ.get('SKILL_PARAM_SITE', '').strip().upper().removeprefix('USGS-')
    product = os.environ.get('SKILL_PARAM_PRODUCT', 'daily').strip().lower()
    start = os.environ.get('SKILL_PARAM_START', '').strip()
    end = os.environ.get('SKILL_PARAM_END', '').strip()
    pcode = os.environ.get('SKILL_PARAM_PARAMETER_CODE', '00060').strip()
    out_dir = Path(os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Data/raw'))

    if product == 'sites':
        emit(find_gages(os.environ.get('SKILL_PARAM_BBOX', '').strip(), pcode,
                        float(os.environ.get('SKILL_PARAM_MIN_YEARS', '0') or 0), out_dir))
        return
    if not site.isdigit():
        fail(f"site must be a USGS site number (digits), got '{site}'")
    if product not in ('daily', 'peaks', 'both'):
        fail(f"product must be daily, peaks or both, got '{product}'")
    for label, d in (('start', start), ('end', end)):
        if d:
            try:
                date.fromisoformat(d)
            except ValueError:
                fail(f"{label} must be YYYY-MM-DD, got '{d}'")

    site_id = f"USGS-{site}"
    if os.environ.get('SKILL_PARAM_CHECK_ONLY', '').lower() in ('1', 'true', 'yes'):
        products = ['daily', 'peaks'] if product == 'both' else [product]
        checks = [coverage(site_id, pcode, p, start, end) for p in products]
        worst = next((s for s in ('unavailable', 'partial', 'available') if any(c['status'] == s for c in checks)))
        emit({"type": "complete", "site": site_id, "site_info": site_metadata(site_id),
              "availability": {"status": worst, "detail": '; '.join(c['detail'] for c in checks), "products": checks}})
        return

    out_dir.mkdir(parents=True, exist_ok=True)
    result = {"type": "complete", "site": site_id, "parameter_code": pcode,
              "source": "USGS Water Data OGC API v1", "site_info": site_metadata(site_id), "outputs": []}

    if product in ('daily', 'both'):
        result['daily'] = fetch_daily(site_id, pcode, start, end, out_dir, site)
        result['outputs'].append(result['daily']['file'])
        emit({"type": "progress", "message": f"Daily: {result['daily']['n_days']} days, {result['daily']['start']} to {result['daily']['end']}"})
    if product in ('peaks', 'both'):
        result['peaks'] = fetch_peaks(site_id, pcode, out_dir, site, start, end)
        result['outputs'].append(result['peaks']['file'])
        emit({"type": "progress", "message": f"Peaks: {result['peaks']['n_peaks']} water years"})

    result['output_file'] = result['outputs'][0]
    daily = result.get('daily')
    result['claim_result'] = {
        "record_gt_10yr": (daily['record_years'] if daily else result['peaks']['n_peaks']) >= 10,
        "record_gt_30yr": (daily['record_years'] if daily else result['peaks']['n_peaks']) >= 30,
        **({"daily_completeness_gt_95pct": daily['completeness'] >= 0.95} if daily else {}),
    }
    emit(result)


if __name__ == '__main__':
    main()
