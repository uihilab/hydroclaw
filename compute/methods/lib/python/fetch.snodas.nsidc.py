# SNODAS daily grids (NOHRSC, NSIDC G02158) from the open NSIDC HTTPS archive. For each day the
# daily tar is read in memory; the product grids are flat 16-bit signed big-endian integers with a
# text header (NSIDC user guide): 1034 SWE and 1036 snow depth in metres x 1000, 1044 melt runoff
# at the base of the pack in metres x 100000 (24 h total, 06-06 UTC). Cell centres come from the
# header's benchmark coordinates and resolution. The box is clipped and written as CF NetCDF:
# snow_water_equivalent (mm), snow_depth (m), snowmelt (mm). Days missing from the archive are
# listed, not filled. Params: bbox [w, s, e, n], start, end, variables (snow_water_equivalent,
# snow_depth, snowmelt), masked (true: contiguous U.S. from 2003-09-30; false: with southern
# Canada from 2009-12-09).
import gzip
import io
import tarfile
import urllib.error
import urllib.request

import numpy as np
import pandas as pd
import xarray as xr

p = inputs()
if (p.get('product') or 'snodas') != 'snodas':
    fail(f"this script reads SNODAS only, not {p.get('product')}")
b = p.get('bbox')
if b is None:
    fail('bbox [west, south, east, north] is required')
w, s, e, n = [float(x) for x in (b.split(',') if isinstance(b, str) else b)]
if not (p.get('start') and p.get('end')):
    fail('start and end are required')
days = pd.date_range(p['start'], p['end'], freq='D')
if len(days) > 400:
    fail(f'{len(days)} days requested; SNODAS tars are 20-100 MB each, so split the request (at most 400 days)')
masked = str(p.get('masked', True)).lower() not in ('false', '0', 'no')
want = p.get('variables') or ['snow_water_equivalent', 'snow_depth']
want = [v.strip() for v in (want.split(',') if isinstance(want, str) else want)]
PRODUCTS = {'snow_water_equivalent': ('1034', 1000.0, 'mm', 'surface_snow_amount'),
            'snow_depth': ('1036', 1000.0, 'm', 'surface_snow_thickness'),
            'snowmelt': ('1044', 100000.0, 'mm', 'surface_snow_melt_amount')}
bad = [v for v in want if v not in PRODUCTS]
if bad:
    fail(f'unknown variables {bad}; use {list(PRODUCTS)}')
base = 'https://noaadata.apps.nsidc.org/NOAA/G02158/' + ('masked' if masked else 'unmasked')


def header(txt):
    h = {}
    for line in txt.splitlines():
        k, _, v = line.partition(':')
        h[k.strip()] = v.strip()
    return h


frames, missing, urls = {v: [] for v in want}, [], []
lat = lon = None
for d in days:
    name = f"SNODAS_{'' if masked else 'unmasked_'}{d:%Y%m%d}.tar"
    url = f'{base}/{d:%Y}/{d:%m_%b}/{name}'
    raw = None
    for attempt in range(4):   # the archive drops long transfers now and then; retry the same file
        try:
            raw = urllib.request.urlopen(url, timeout=300).read()
            break
        except urllib.error.HTTPError as err:
            if err.code == 404:
                break
            if attempt == 3:
                fail(f'{url}: HTTP {err.code}')
        except (ConnectionError, TimeoutError, urllib.error.URLError, OSError) as err:
            if attempt == 3:
                fail(f'{url}: {type(err).__name__}: {err}')
    if raw is None:
        missing.append(str(d.date()))
        continue
    urls.append(url)
    tar = tarfile.open(fileobj=io.BytesIO(raw))
    names = tar.getnames()
    for v in want:
        code, scale, units, cf = PRODUCTS[v]
        dat = next((m for m in names if f'ssmv1{code}' in m and m.endswith('.dat.gz')), None)
        txt = next((m for m in names if f'ssmv1{code}' in m and (m.endswith('.txt.gz') or m.endswith('.Hdr.gz') or m.endswith('.hdr.gz'))), None)
        if not dat or not txt:
            fail(f'{name} has no product {code}')
        h = header(gzip.decompress(tar.extractfile(txt).read()).decode('latin-1'))
        nc, nr = int(h['Number of columns']), int(h['Number of rows'])
        x0, y0 = float(h['Benchmark x-axis coordinate']), float(h['Benchmark y-axis coordinate'])
        dx, dy = float(h['X-axis resolution']), float(h['Y-axis resolution'])
        nodata = float(h.get('No data value', -9999))
        grid = np.frombuffer(gzip.decompress(tar.extractfile(dat).read()), dtype='>i2').reshape(nr, nc)
        lons = x0 + dx * np.arange(nc)
        lats = y0 - dy * np.arange(nr)
        ci = np.where((lons >= w) & (lons <= e))[0]
        ri = np.where((lats >= s) & (lats <= n))[0]
        if not len(ci) or not len(ri):
            fail('the bbox lies outside the SNODAS grid')
        sub = grid[ri[0]:ri[-1] + 1, ci[0]:ci[-1] + 1].astype(float)
        sub[sub == nodata] = np.nan
        # integers / scale factor = metres; SWE and melt are reported in mm, depth in m
        frames[v].append((d, sub / scale * (1000.0 if units == 'mm' else 1.0)))
        lat, lon = lats[ri[0]:ri[-1] + 1], lons[ci[0]:ci[-1] + 1]
if not urls:
    fail(f'no SNODAS files for {days[0].date()}..{days[-1].date()} (missing: {missing[:5]})')
ds = xr.Dataset(coords={'time': [t for t, _ in frames[want[0]]], 'lat': lat, 'lon': lon})
for v in want:
    code, scale, units, cf = PRODUCTS[v]
    ds[v] = (('time', 'lat', 'lon'), np.stack([a for _, a in frames[v]]))
    ds[v].attrs = {'units': units, 'standard_name': cf, 'snodas_product': code}
ds['lat'].attrs = {'units': 'degrees_north', 'standard_name': 'latitude'}
ds['lon'].attrs = {'units': 'degrees_east', 'standard_name': 'longitude'}
ds.attrs = {'source': 'NOHRSC SNODAS (NSIDC G02158) ' + ('masked' if masked else 'unmasked'), 'conventions': 'CF-1.8',
            'time': 'SWE and depth are 06 UTC snapshots; melt runoff is the 24 h total ending 06 UTC'}
path = out('snodas.nc')
ds.to_netcdf(path)
stats = {v: round(float(np.nanmax(ds[v].values)), 3) if np.isfinite(ds[v].values).any() else None for v in want}
complete({'output_file': str(path), 'days': len(urls), 'missing_days': missing, 'shape': [int(ds.sizes[k]) for k in ('time', 'lat', 'lon')],
          'variables': want, 'max': stats, 'units': {v: PRODUCTS[v][2] for v in want}, 'source': base})
