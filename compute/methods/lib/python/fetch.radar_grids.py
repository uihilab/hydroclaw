# Sub-daily radar and multisensor grids, cropped to a bounding box and written as CF NetCDF (time in UTC).
#   mrms:   NOAA MRMS GRIB2 files on the AWS open-data bucket noaa-mrms-pds (CONUS, 0.01 degree,
#           14 Oct 2020 onward); file times are valid (end-of-accumulation) times. Flag values are set to
#           missing: -3 (no coverage) and -999 for QPE and rates, -99 and -999 for reflectivity, -999 and
#           -9999 for FLASH products.
#   stage4: NCEP Stage IV GRIB (HRAP polar-stereographic, about 4 km) from the Iowa Environmental
#           Mesonet archive; 01h every hour, 06h at 00/06/12/18 UTC, 24h at 12 UTC; 9999 is missing.
#   ffg:    RFC flash flood guidance 5-km national mosaic (GRIB2, IEM archive), issuances at
#           00/06/12/18 UTC, one band per duration (1, 3, 6, 12, 24 h); 9999 is missing.
# Decoding is GDAL's GRIB driver through rasterio. Params: product, bbox, start, end, step_minutes.
import gzip, re, io
import numpy as np
import pandas as pd
import xarray as xr
import rasterio
from rasterio.io import MemoryFile
from rasterio.windows import from_bounds, Window
from rasterio.warp import transform_bounds
from urllib.request import urlopen
from urllib.error import HTTPError
from urllib.parse import quote
from range_read import guard, meter
p = inputs()
mode = str(p.get('source') or __MODE__ or 'mrms')
bbox = p.get('bbox')
if isinstance(bbox, str): bbox = [float(x) for x in bbox.split(',')]
if isinstance(bbox, dict): bbox = [bbox['west'], bbox['south'], bbox['east'], bbox['north']]
if not bbox and p.get('geometry'):
    import geopandas as gpd   # the box of a basin or area polygon, padded by two MRMS cells
    b = gpd.read_file(p['geometry']).to_crs('EPSG:4326').total_bounds
    bbox = [b[0] - 0.02, b[1] - 0.02, b[2] + 0.02, b[3] + 0.02]
if not bbox or len(bbox) != 4: fail('bbox ([west, south, east, north], decimal degrees) or geometry (GeoJSON) is required')
w, s, e, n = map(float, bbox)
if not (p.get('start') and p.get('end')): fail('start and end are required (ISO 8601, UTC)')
def utc(x):
    t = pd.Timestamp(x)
    return t.tz_localize('UTC') if t.tzinfo is None else t.tz_convert('UTC')
t0, t1 = utc(p['start']), utc(p['end'])
if t1 < t0: fail('end is before start')
MAXFILES = 1500
def get(url):
    b = urlopen(url, timeout=180).read()
    meter.add(len(b))
    return b

def crop_geographic(data_bytes, product):
    # MRMS lat/lon grid: crop the window that covers the box; cell centres from the window transform
    with MemoryFile(data_bytes) as mf, mf.open() as r:
        win = from_bounds(w, s, e, n, r.transform).round_offsets().round_lengths()
        win = win.intersection(Window(0, 0, r.width, r.height))
        a = r.read(1, window=win).astype('float32'); tr = r.window_transform(win); tags = r.tags(1)
    lon = tr.c + tr.a * (np.arange(a.shape[1]) + 0.5); lat = tr.f + tr.e * (np.arange(a.shape[0]) + 0.5)
    return a, lat, lon, tags

def flag_missing(a, product):
    pr = product.lower()
    if 'reflectivity' in pr or 'hsr' in pr: a[a <= -99] = np.nan
    elif pr.startswith('flash'): a[a <= -999] = np.nan
    else: a[a < 0] = np.nan
    return a

VAR = [('flash_qpe_ari', 'return_period', 'yr'), ('flash_qpe_ffg', 'precipitation_exceedance_ratio', '1'),
       ('unitstreamflow', 'unit_discharge', 'm3 s-1 km-2'), ('streamflow', 'discharge', 'm3 s-1'),
       ('preciprate', 'precipitation_rate', 'mm h-1'), ('reflectivity', 'radar_reflectivity', 'dBZ'), ('hsr', 'radar_reflectivity', 'dBZ'),
       ('qpe', 'precipitation', 'mm')]
def variable_of(product):
    pr = product.lower()
    for key, v, u in VAR:
        if key in pr: return v, u
    fail(f'product {product} is not one this fetcher maps to a graph variable (QPE, PrecipRate, reflectivity, FLASH ARI/FFG/CREST)')

if mode == 'mrms':
    product = str(p.get('product') or 'MultiSensor_QPE_01H_Pass2_00.00')
    if t0 < pd.Timestamp('2020-10-14', tz='UTC'): fail('The AWS MRMS archive starts on 2020-10-14; earlier MRMS v11 files are in the IEM archive (https://mtarchive.geol.iastate.edu/), which this script does not read')
    var, unit = variable_of(product)
    keys, sizes = [], {}
    for day in pd.date_range(t0.floor('D'), t1.floor('D'), freq='D'):
        token = None
        while True:   # S3 ListObjectsV2 returns at most 1000 keys per page
            q = f'https://noaa-mrms-pds.s3.amazonaws.com/?list-type=2&prefix=CONUS/{product}/{day:%Y%m%d}/'
            if token: q += '&continuation-token=' + quote(token, safe='')
            xml = get(q).decode()
            found = re.findall(r'<Key>([^<]+\.grib2\.gz)</Key>.*?<Size>(\d+)</Size>', xml, re.S)
            keys += [k for k, _ in found]; sizes.update(found)
            m = re.search(r'<NextContinuationToken>([^<]+)</NextContinuationToken>', xml)
            if not m: break
            token = m.group(1)
    if not keys: fail(f'No {product} files in the AWS archive for {t0:%Y-%m-%d} to {t1:%Y-%m-%d}; check the product name (e.g. MultiSensor_QPE_01H_Pass2_00.00)')
    times = pd.to_datetime([re.search(r'_(\d{8}-\d{6})\.grib2\.gz$', k).group(1) for k in keys], format='%Y%m%d-%H%M%S', utc=True)
    files = pd.DataFrame({'key': keys, 'time': times}).drop_duplicates('time').sort_values('time')
    files = files[(files.time >= t0) & (files.time <= t1)]
    step = p.get('step_minutes')
    if step: files = files.groupby(files.time.dt.floor(f'{int(step)}min')).head(1)
    elif '_01H' in product and 'QPE' in product.upper() and 'FLASH' not in product.upper(): files = files[files.time.dt.minute == 0]
    if files.empty: fail(f'No {product} files between {t0} and {t1}')
    if len(files) > MAXFILES: fail(f'{len(files)} files requested; narrow the period or set step_minutes (limit {MAXFILES})')
    # MRMS files are gzipped whole-CONUS GRIB2 (no .idx, no byte ranges inside gzip): the size guard uses the
    # listed object sizes, so a long period stops before any download
    est = sum(int(sizes.get(k, 0)) for k in files.key)
    guard(est, p, f'MRMS {product} ({len(files)} files)', 'a shorter period, or step_minutes')
    # files are fetched and decoded in parallel (each is a full CONUS grid); results keep file order
    from concurrent.futures import ThreadPoolExecutor
    def one(k):
        return crop_geographic(gzip.decompress(get('https://noaa-mrms-pds.s3.amazonaws.com/' + k)), product)
    emit(type='progress', message=f'Downloading {len(files)} {product} files')
    with ThreadPoolExecutor(max_workers=8) as pool:
        got = list(pool.map(one, files.key))
    grids = [flag_missing(a, product) for a, _, _, _ in got]
    lat, lon = got[0][1], got[0][2]
    arr = np.stack(grids); tt = files.time.dt.tz_convert(None).to_numpy()
    ds = xr.Dataset({var: (('time', 'lat', 'lon'), arr)}, coords={'time': tt, 'lat': lat, 'lon': lon})
    ds['lat'].attrs.update(units='degrees_north', standard_name='latitude'); ds['lon'].attrs.update(units='degrees_east', standard_name='longitude')
    source = f'NOAA MRMS {product}, AWS noaa-mrms-pds'
    grid = 'MRMS 0.01 degree lat/lon'
elif mode in ('stage4', 'ffg'):
    if mode == 'stage4':
        dur = str(p.get('product') or '01h').lower().replace('stage4_', '')
        if dur not in ('01h', '06h', '24h'): fail('Stage IV product must be 01h, 06h or 24h')
        hours = {'01h': range(24), '06h': (0, 6, 12, 18), '24h': (12,)}[dur]
        stamps = [t for t in pd.date_range(t0.ceil('h'), t1.floor('h'), freq='h') if t.hour in hours]
        url = lambda t: f'https://mesonet.agron.iastate.edu/archive/data/{t:%Y/%m/%d}/stage4/ST4.{t:%Y%m%d%H}.{dur}.grib'
        var, unit = 'precipitation', 'mm'
        source = f'NCEP Stage IV {dur}, Iowa Environmental Mesonet archive'
    else:
        stamps = [t for t in pd.date_range(t0.floor('6h'), t1.floor('h'), freq='6h')]
        url = lambda t: f'https://mesonet.agron.iastate.edu/archive/data/{t:%Y/%m/%d}/model/ffg/5kmffg_{t:%Y%m%d%H}.grib2'
        var, unit = 'flash_flood_guidance', 'mm'
        source = 'RFC flash flood guidance 5-km mosaic, Iowa Environmental Mesonet archive'
    if not stamps: fail('No file times fall in the period')
    if len(stamps) > MAXFILES: fail(f'{len(stamps)} files requested; narrow the period (limit {MAXFILES})')
    grids = []; kept = []; missing = []; durations = None
    for t in stamps:
        try:
            raw = get(url(t))
        except HTTPError as err:
            if err.code == 404: missing.append(str(t)); continue
            raise
        with MemoryFile(raw) as mf, mf.open() as r:
            b = transform_bounds('EPSG:4326', r.crs, w, s, e, n, densify_pts=21)
            win = from_bounds(*b, r.transform).round_offsets().round_lengths().intersection(Window(0, 0, r.width, r.height))
            bands = []; durs = []
            for i in range(1, r.count + 1):
                a = r.read(i, window=win).astype('float32'); a[a >= 9999] = np.nan; a[a < 0] = np.nan
                bands.append(a); tg = r.tags(i)
                durs.append(round((int(tg['GRIB_VALID_TIME']) - int(tg['GRIB_REF_TIME'])) / 3600) if mode == 'ffg' else None)
            tr = r.window_transform(win); crs = r.crs
        if mode == 'ffg': durations = durs; grids.append(np.stack(bands))
        else: grids.append(bands[0])
        kept.append(t)
    if not grids: fail(f'No files found for the period ({len(missing)} missing)')
    ny, nx = grids[0].shape[-2:]
    x = tr.c + tr.a * (np.arange(nx) + 0.5); y = tr.f + tr.e * (np.arange(ny) + 0.5)
    from pyproj import Transformer
    X, Y = np.meshgrid(x, y); lon2, lat2 = Transformer.from_crs(crs, 'EPSG:4326', always_xy=True).transform(X, Y)
    tt = pd.DatetimeIndex(kept).tz_convert(None).to_numpy()
    if mode == 'ffg':
        ds = xr.Dataset({var: (('time', 'duration_hours', 'y', 'x'), np.stack(grids))}, coords={'time': tt, 'duration_hours': durations, 'y': y, 'x': x})
    else:
        ds = xr.Dataset({var: (('time', 'y', 'x'), np.stack(grids))}, coords={'time': tt, 'y': y, 'x': x})
    ds = ds.assign_coords(lat=(('y', 'x'), lat2.astype('float32')), lon=(('y', 'x'), lon2.astype('float32')))
    ds.attrs['crs_wkt'] = crs.to_wkt(); ds.attrs['missing_files'] = ', '.join(missing)
    grid = 'native projected grid (x, y in m; lat and lon of cell centres as coordinates)'
else:
    fail(f'source {mode} is not mrms, stage4 or ffg')

ds[var].attrs.update(units=unit, long_name=var.replace('_', ' '))
ds['time'].attrs['long_name'] = 'valid time (UTC); end of the accumulation period' if var == 'precipitation' else ('issuance time (UTC)' if mode == 'ffg' else 'valid time (UTC)')
ds.attrs.update(source=source, Conventions='CF-1.8', bbox=f'{w},{s},{e},{n}')
path = out(f'{var}_{mode}.nc')
ds.to_netcdf(path, encoding={var: {'zlib': True, 'complevel': 4}})
vals = ds[var].values
complete({'output_file': str(path), 'variable': var, 'units': unit, 'source': source, 'grid': grid, 'frames': int(ds.sizes['time']),
          'shape': {k: int(v) for k, v in ds.sizes.items()}, 'start': str(pd.Timestamp(ds.time.values[0])) + 'Z', 'end': str(pd.Timestamp(ds.time.values[-1])) + 'Z',
          'missing_fraction': float(np.isnan(vals).mean()), 'maximum': float(np.nanmax(vals)) if np.isfinite(vals).any() else None,
          'time_zone': 'UTC', **meter.record(globals().get('est'))})
