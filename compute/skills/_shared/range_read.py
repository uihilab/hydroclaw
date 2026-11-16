"""
compute/skills/_shared/range_read.py
Range-first reads for fetch scripts: read only the bytes a step's bbox, period and
variables need, never whole files.

  meter                      bytes read in this run (object-store and HTTP range reads)
  guard(est, p, what, how, narrowed)
                             report the byte estimate; stop only when the selection is not
                             narrowed in space (no bbox, point, feature ids or polygon), i.e. the
                             read would take the whole domain. No size cap: long periods are fine
  time_blocks(i0, i1, ...)   chunk-aligned time blocks (block: day, week, month, year or steps), so
                             a long period is read and written a block at a time
  TimeAppender(path)         append Dataset blocks along time to one NetCDF4 file
  point_of(p)                (lon, lat) from point [lon, lat] or latitude/longitude, or None
  filesystem(protocol)       anonymous fsspec filesystem (s3, gs, http) whose reads are metered
  open_zarr(url)             Zarr store on S3 or GCS, consolidated metadata, lazy
  zarr_estimate(...)         bytes of the chunks a selection touches (object sizes, sampled)
  open_h5(url)               remote NetCDF4/HDF5 as an h5py File read by byte range
  open_netcdf(url, refs)     the same through xarray (h5netcdf), or a kerchunk reference
  h5_estimate(dset, sel)     stored bytes of the HDF5 chunks a selection touches
  grib_messages(url, match)  GRIB2 messages picked from the NOAA .idx sidecar, HTTP Range
  grib_to_dataset(bytes)     decode GRIB2 messages (GDAL) and crop them to a bbox
  cog_window(url, bbox)      windowed COG/GeoTIFF read (rasterio over HTTP, /vsicurl/)
  axis_index(values, lo, hi) positions of a 1-D coordinate inside [lo, hi]
  nldi_comid(site)           NHDPlus COMID (= NWM feature_id) of a USGS site, from NLDI
"""
import json
import re
from urllib.request import Request, urlopen

import numpy as np

from hydroclaw import emit, fail

GB = 1024 ** 3


def lst(v):
    if v is None or v == '':
        return []
    if isinstance(v, (list, tuple)):
        return list(v)
    return [x.strip() for x in str(v).split(',') if x.strip()]


def truthy(v):
    return v is True or str(v).strip().lower() in ('1', 'true', 'yes', 'y')


class Meter:
    """Bytes this run read from remote sources."""

    def __init__(self):
        self.bytes = 0
        self.requests = 0
        self._files = []

    def add(self, n):
        self.bytes += int(n or 0)
        self.requests += 1

    def track(self, f):
        self._files.append(f)
        return f

    def total(self):
        extra = 0
        for f in self._files:
            extra += int(getattr(getattr(f, 'cache', None), 'total_requested_bytes', 0) or 0)
        return self.bytes + extra

    def record(self, estimated=None):
        n = self.total()
        r = {'bytes_read': n, 'mb_read': round(n / 1e6, 3), 'range_requests': self.requests}
        if estimated is not None:
            r['bytes_estimated'] = int(estimated)
        return r


meter = Meter()
_PATCHED = set()


def _patch(cls):
    """Count every _cat_file (whole object or byte range) of an async fsspec filesystem."""
    if cls in _PATCHED or not hasattr(cls, '_cat_file'):
        return
    _PATCHED.add(cls)
    orig = cls._cat_file

    async def _cat_file(self, path, *args, **kwargs):
        b = await orig(self, path, *args, **kwargs)
        meter.add(len(b) if b is not None else 0)
        return b

    cls._cat_file = _cat_file


def guard(estimated, p, what, narrow, narrowed=True):
    """Report the estimated bytes before reading. There is no size cap: a long record for a region,
    point or feature is legitimate and is read in time blocks. The read stops only when the selection
    is not narrowed in space (no bbox, point, feature ids or polygon), so it would take the whole
    domain; `narrow` says how to narrow it. max_gb, when a step gives it, is advisory only."""
    if not narrowed:
        fail(f'{what}: the selection is not narrowed in space, so it would read the whole domain (about '
             f'{estimated / GB:.3f} GB, {int(estimated):,} bytes, from chunk sizes). Narrow it: {narrow}.')
    msg = f'{what}: reading about {estimated / 1e6:.1f} MB ({int(estimated):,} bytes estimated from chunk sizes)'
    if p.get('max_gb') not in (None, '') and estimated > float(p['max_gb']) * GB:
        msg += f'; above the advisory max_gb {float(p["max_gb"]):g}, read in time blocks'
    emit(type='progress', message=msg)


def chunk_len(ds, var, dim):
    """Stored chunk length of var along dim."""
    da = ds[var]
    pref = da.encoding.get('preferred_chunks')
    if isinstance(pref, dict) and dim in pref:
        return int(pref[dim])
    ch = da.encoding.get('chunks')
    if ch and len(ch) == da.ndim:
        return int(ch[da.dims.index(dim)])
    if da.chunks:
        return int(max(da.chunks[da.dims.index(dim)]))
    return int(da.sizes[dim])


def block_steps(p, step_hours, default='month'):
    """Time steps per read block from the step's `block`: day, week, month, year or a number of steps."""
    b = str(p.get('block') or default).strip().lower()
    hours = {'day': 24, 'week': 168, 'month': 744, 'year': 8784}.get(b)
    if hours is None:
        if not b.isdigit() or int(b) < 1:
            fail(f"block must be day, week, month, year or a number of time steps, got '{b}'")
        return int(b)
    return max(1, int(round(hours / float(step_hours))))


def time_blocks(i0, i1, chunk, steps):
    """[a, b) index blocks over i0..i1 (inclusive), aligned to the stored time chunks, each about
    `steps` long and at least one chunk, so no chunk is read twice."""
    chunk = max(1, int(chunk or 1))
    n = max(1, int(round(max(int(steps), chunk) / chunk))) * chunk
    out, a = [], int(i0)
    while a <= i1:
        b = min(int(i1) + 1, (a // n + 1) * n)
        out.append((a, b))
        a = b
    return out


class TimeAppender:
    """Append Dataset blocks along time to one NetCDF4 file (unlimited time axis), so a long period
    is written as it is read and memory holds one block."""

    def __init__(self, path, time='time'):
        self.path, self.time, self.nc, self.steps = path, time, None, 0
        self.first = self.last = None

    def add(self, ds):
        import netCDF4
        t = self.time
        idx = ds.indexes[t]
        if self.nc is None:
            cal = getattr(idx, 'calendar', None) or 'standard'
            self.calendar = cal
            self.units = 'hours since 1970-01-01 00:00:00' if cal in ('standard', 'gregorian', 'proleptic_gregorian') else 'days since 1850-01-01 00:00:00'
            nc = netCDF4.Dataset(self.path, 'w', format='NETCDF4')
            for d, n in ds.sizes.items():
                nc.createDimension(d, None if d == t else n)
            keep = lambda a: {k: v for k, v in a.items() if isinstance(v, (str, int, float))}
            for c in ds.coords:
                if ds[c].dims == (c,) and c != t:
                    v = nc.createVariable(c, ds[c].dtype if ds[c].dtype.kind in 'fiu' else 'f8', (c,))
                    v[:] = ds[c].values
                    v.setncatts(keep(ds[c].attrs))
            tv = nc.createVariable(t, 'f8', (t,))
            tv.units, tv.calendar = self.units, cal
            for v in ds.data_vars:
                x = nc.createVariable(v, 'f4', ds[v].dims, zlib=True, complevel=4, fill_value=np.float32(np.nan))
                x.setncatts(keep(ds[v].attrs))
            nc.setncatts(keep(ds.attrs))
            self.nc = nc
        n0, n = len(self.nc.dimensions[t]), ds.sizes[t]
        dates = idx.to_pydatetime() if hasattr(idx, 'to_pydatetime') else list(idx)
        self.nc[t][n0:n0 + n] = netCDF4.date2num(list(dates), self.units, self.calendar)
        for v in ds.data_vars:
            dims = ds[v].dims
            sl = tuple(slice(n0, n0 + n) if d == t else slice(None) for d in dims)
            self.nc[v][sl] = ds[v].values.astype('f4')
        self.nc.sync()
        self.steps += n
        self.first = self.first if self.first is not None else str(idx[0])
        self.last = str(idx[-1])

    def close(self):
        if self.nc is not None:
            self.nc.close()


def split_url(url):
    if '://' not in url:
        return 'file', url
    proto, rest = url.split('://', 1)
    return ('gs' if proto == 'gcs' else proto), (url if proto in ('http', 'https') else rest)


def filesystem(protocol):
    import fsspec
    if protocol == 's3':
        fs = fsspec.filesystem('s3', anon=True)
    elif protocol == 'gs':
        fs = fsspec.filesystem('gcs', token='anon')
    else:
        fs = fsspec.filesystem(protocol)
    _patch(type(fs))
    return fs


def https_url(url):
    proto, rest = split_url(url)
    if proto == 's3':
        bucket, _, key = rest.partition('/')
        return f'https://{bucket}.s3.amazonaws.com/{key}'
    if proto == 'gs':
        return f'https://storage.googleapis.com/{rest}'
    return url


def _time_coder():
    import xarray as xr
    try:
        return xr.coders.CFDatetimeCoder(use_cftime=True)
    except Exception:
        return True


def open_zarr(url, cftime=False):
    """Lazy Zarr store (anonymous); only the chunks a later selection touches are read."""
    import xarray as xr
    proto, root = split_url(url)
    fs = filesystem(proto)
    kw = {'chunks': None, 'decode_timedelta': False}
    if cftime:
        kw['decode_times'] = _time_coder()
    try:
        ds = xr.open_zarr(fs.get_mapper(root), consolidated=True, **kw)
    except Exception:
        ds = xr.open_zarr(fs.get_mapper(root), consolidated=None, **kw)
    return ds, fs, root


def _per_dim(shape, chunks, sel, dims):
    """Chunk indices touched along each dimension."""
    out = []
    for size, cs, d in zip(shape, chunks, dims):
        s = sel.get(d)
        if s is None:
            idx = np.arange(0, (size + cs - 1) // cs)
        elif isinstance(s, slice):
            a, b, _ = s.indices(size)
            idx = np.arange(a // cs, (max(b, a + 1) - 1) // cs + 1)
        else:
            idx = np.unique(np.asarray(s, dtype=np.int64) // cs)
        out.append(idx)
    return out


def zarr_estimate(ds, var, sel, fs=None, root=None, sample=16):
    """Bytes of the stored chunks a selection touches. sel: {dim: slice | index array}.
    Few chunks: their object sizes; many: mean size of a sample times the count;
    sizes unknown: uncompressed size."""
    da = ds[var]
    pref = da.encoding.get('preferred_chunks')
    chunks = da.encoding.get('chunks')
    if isinstance(pref, dict) and all(d in pref for d in da.dims):
        chunks = [pref[d] for d in da.dims]
    elif not chunks or len(chunks) != da.ndim:
        chunks = [max(c) for c in da.chunks] if da.chunks else list(da.shape)
    per = _per_dim(da.shape, chunks, sel, da.dims)
    n = int(np.prod([len(x) for x in per])) if per else 1
    raw = n * int(np.prod(chunks)) * np.dtype(da.encoding.get('dtype', da.dtype)).itemsize
    if fs is None or root is None:
        return raw
    try:
        sep = '.'
        meta = json.loads(fs.cat(f'{root}/{var}/.zarray'))
        sep = meta.get('dimension_separator') or '.'
        key = lambda c: f'{root}/{var}/' + sep.join(str(int(i)) for i in c)
    except Exception:
        key = lambda c: f'{root}/{var}/c/' + '/'.join(str(int(i)) for i in c)
    import itertools
    combos = itertools.product(*per)
    picks = list(itertools.islice(combos, sample))
    sizes = []
    for c in picks:
        try:
            sizes.append(fs.size(key(c)))
        except Exception:
            sizes.append(0)
    if not sizes or not any(sizes):
        return raw
    return int(sum(sizes)) if n <= len(sizes) else int(np.mean(sizes) * n)


def open_h5(url, block_size=2 ** 20):
    """Remote NetCDF4/HDF5 opened with h5py through an fsspec file: reads go by byte range."""
    import h5py
    proto, path = split_url(url)
    fs = filesystem(proto)
    f = meter.track(fs.open(path, 'rb', block_size=block_size, cache_type='blockcache'))
    return h5py.File(f, 'r')


def h5_estimate(dset, sel):
    """Stored (compressed) bytes of the HDF5 chunks a selection touches. sel: per-axis slice or index array."""
    if dset.chunks is None:
        idx = [np.arange(*(s.indices(n)[:2])) if isinstance(s, slice) else np.asarray(s) for s, n in zip(sel, dset.shape)]
        return int(np.prod([len(i) for i in idx])) * dset.dtype.itemsize
    dims = list(range(dset.ndim))
    per = _per_dim(dset.shape, dset.chunks, dict(zip(dims, sel)), dims)
    total = 0
    import itertools
    for c in itertools.product(*per):
        off = tuple(int(i) * cs for i, cs in zip(c, dset.chunks))
        try:
            total += dset.id.get_chunk_info_by_coord(off).size
        except Exception:
            total += int(np.prod(dset.chunks)) * dset.dtype.itemsize
    return total


def open_netcdf(url, refs=None, block_size=2 ** 21):
    """Remote NetCDF4/HDF5 through xarray: a kerchunk reference when given, else h5netcdf by byte range."""
    import xarray as xr
    proto, path = split_url(url)
    if refs:
        opts = {'anon': True} if proto == 's3' else ({'token': 'anon'} if proto == 'gs' else {})
        filesystem(proto)
        return xr.open_dataset('reference://', engine='zarr', chunks=None, decode_timedelta=False,
                               backend_kwargs={'consolidated': False, 'storage_options': {
                                   'fo': refs, 'remote_protocol': proto if proto != 'file' else None, 'remote_options': opts}})
    fs = filesystem(proto)
    f = meter.track(fs.open(path, 'rb', block_size=block_size, cache_type='blockcache'))
    return xr.open_dataset(f, engine='h5netcdf', chunks=None, decode_timedelta=False)


def encoding_estimate(da, sel):
    """Uncompressed bytes of the chunks (encoding chunksizes) a selection touches."""
    cs = da.encoding.get('chunksizes') or da.encoding.get('chunks') or da.shape
    per = _per_dim(da.shape, cs, sel, da.dims)
    return int(np.prod([len(x) for x in per])) * int(np.prod(cs)) * da.dtype.itemsize


def http_get(url, start=None, end=None, timeout=120):
    headers = {'User-Agent': 'HydroClaw'}
    if start is not None:
        headers['Range'] = f'bytes={start}-{"" if end is None else end}'
    with urlopen(Request(https_url(url), headers=headers), timeout=timeout) as r:
        b = r.read()
    meter.add(len(b))
    return b


def http_size(url):
    with urlopen(Request(https_url(url), method='HEAD', headers={'User-Agent': 'HydroClaw'}), timeout=60) as r:
        return int(r.headers.get('Content-Length') or 0)


def grib_index(url):
    """The .idx sidecar as rows {n, start, end, field}; field is 'VAR:LEVEL:FORECAST:'."""
    text = http_get(url + '.idx').decode('utf-8', 'replace')
    rows = []
    for line in text.splitlines():
        parts = line.split(':')
        if len(parts) < 4 or not parts[1].isdigit():
            continue
        rows.append({'n': parts[0], 'start': int(parts[1]), 'field': ':'.join(parts[3:])})
    for a, b in zip(rows, rows[1:]):
        a['end'] = b['start'] - 1
    if rows:
        rows[-1]['end'] = None
    return rows


def grib_messages(url, match, p, what='GRIB2'):
    """Download only the GRIB2 messages whose idx field matches the regex `match`."""
    rows = grib_index(url)
    if not rows:
        fail(f'{url}.idx has no message index; this reader needs the .idx sidecar')
    pat = re.compile(match or '.')
    pick = [r for r in rows if pat.search(r['field'])]
    if not pick:
        fail(f'No message in {url} matches {match!r}; fields include {sorted({r["field"] for r in rows[:40]})}')
    if pick[-1]['end'] is None:
        pick[-1]['end'] = http_size(url) - 1
    est = sum(r['end'] - r['start'] + 1 for r in pick)
    guard(est, p, what, 'give variables or match (GRIB2 is read by whole message)')
    ranges = []
    for r in pick:   # adjacent messages become one request
        if ranges and ranges[-1][1] + 1 == r['start']:
            ranges[-1][1] = r['end']
        else:
            ranges.append([r['start'], r['end']])
    data = b''.join(http_get(url, a, b) for a, b in ranges)
    return data, [r['field'] for r in pick], est


def _crop(src, bbox):
    from rasterio.warp import transform_bounds
    from rasterio.windows import Window, from_bounds
    w, s, e, n = bbox
    if src.crs and src.crs.is_geographic:
        if src.bounds.left >= 0 and src.bounds.right > 180 and w < 0:
            w, e = w + 360, e + 360
    elif src.crs:
        w, s, e, n = transform_bounds('EPSG:4326', src.crs, w, s, e, n, densify_pts=21)
    win = from_bounds(w, s, e, n, src.transform).round_offsets(op='floor').round_lengths(op='ceil')
    win = win.intersection(Window(0, 0, src.width, src.height))
    return win


def _dataset(arrays, names, attrs, tr, crs, times=None):
    import xarray as xr
    h, wdt = arrays[0].shape
    x = tr.c + tr.a * (np.arange(wdt) + 0.5)
    y = tr.f + tr.e * (np.arange(h) + 0.5)
    geo = crs is None or crs.is_geographic
    xd, yd = ('lon', 'lat') if geo else ('x', 'y')
    if geo and x.max() > 180:
        x = np.where(x > 180, x - 360, x)
    ds = xr.Dataset({nm: ((yd, xd), a, at) for nm, a, at in zip(names, arrays, attrs)}, coords={yd: y, xd: x})
    if crs is not None:
        ds.attrs['crs_wkt'] = crs.to_wkt()
    return ds


def grib_to_dataset(data, bbox):
    """Decode GRIB2 messages with GDAL and crop each to the bbox."""
    from rasterio.io import MemoryFile
    arrays, names, attrs = [], [], []
    with MemoryFile(data) as mf, mf.open() as src:
        win = _crop(src, bbox) if bbox else None
        for b in range(1, src.count + 1):
            a = src.read(b, window=win).astype('float32')
            t = src.tags(b)
            nd = src.nodatavals[b - 1]
            if nd is not None:
                a[a == nd] = np.nan
            name = re.sub(r'[^A-Za-z0-9_]+', '_', f"{t.get('GRIB_ELEMENT', 'band')}_{t.get('GRIB_SHORT_NAME', b)}").strip('_')
            while name in names:
                name += f'_{b}'
            arrays.append(a); names.append(name)
            attrs.append({'units': t.get('GRIB_UNIT', '').strip('[]'), 'long_name': t.get('GRIB_COMMENT', ''),
                          'valid_time': t.get('GRIB_VALID_TIME', ''), 'reference_time': t.get('GRIB_REF_TIME', '')})
        tr = src.window_transform(win) if win else src.transform
        return _dataset(arrays, names, attrs, tr, src.crs)


def cog_window(url, bbox, bands=None):
    """Windowed read of a COG/GeoTIFF over HTTP: only the header and the tiles under the window."""
    import rasterio
    env = {'GDAL_DISABLE_READDIR_ON_OPEN': 'EMPTY_DIR', 'CPL_VSIL_CURL_ALLOWED_EXTENSIONS': '.tif,.tiff,.TIF',
           'GDAL_HTTP_MULTIRANGE': 'YES', 'GDAL_HTTP_MERGE_CONSECUTIVE_RANGES': 'YES'}
    with rasterio.Env(**env):
        with rasterio.open('/vsicurl/' + https_url(url)) as src:
            win = _crop(src, bbox) if bbox else None
            idx = [int(b) for b in (bands or range(1, src.count + 1))]
            # tiles under the window, at the stored block size: the bytes GDAL fetches
            bh, bw = src.block_shapes[0]
            wh, ww = (int(win.height), int(win.width)) if win else (src.height, src.width)
            tiles = (int(np.ceil(wh / bh)) + 1) * (int(np.ceil(ww / bw)) + 1)
            est = tiles * bh * bw * np.dtype(src.dtypes[0]).itemsize * len(idx)
            arrays, attrs = [], []
            for b in idx:
                a = src.read(b, window=win).astype('float32')
                if src.nodatavals[b - 1] is not None:
                    a[a == src.nodatavals[b - 1]] = np.nan
                arrays.append(a); attrs.append({'units': (src.units or [''] * src.count)[b - 1] or ''})
            tr = src.window_transform(win) if win else src.transform
            ds = _dataset(arrays, [f'band_{b}' for b in idx], attrs, tr, src.crs)
    meter.add(0)
    return ds, int(est)


def axis_index(values, lo, hi):
    """Positions of a 1-D coordinate inside [lo, hi]; the nearest one when the range falls between points."""
    v = np.asarray(values, dtype='float64')
    i = np.where((v >= min(lo, hi)) & (v <= max(lo, hi)))[0]
    if not len(i):
        i = np.array([int(np.abs(v - (lo + hi) / 2).argmin())])
    return slice(int(i.min()), int(i.max()) + 1)


def lon_index(lon, w, e):
    """Longitude positions for a bbox on a -180..180 or 0..360 axis (index array when it wraps)."""
    lon = np.asarray(lon, dtype='float64')
    if lon.max() > 180:
        w, e = w % 360, e % 360
    if w <= e:
        return axis_index(lon, w, e)
    return np.where((lon >= w) | (lon <= e))[0]


def nldi_comid(site):
    """NHDPlus V2 COMID of a USGS gauge (the NWM feature_id for gauged reaches), from NLDI."""
    site = str(site).replace('USGS-', '').strip()
    for base in ('https://api.water.usgs.gov/nldi/linked-data', 'https://labs.waterdata.usgs.gov/api/nldi/linked-data'):
        try:
            js = json.loads(http_get(f'{base}/nwissite/USGS-{site}?f=json', timeout=60))
            return int(js['features'][0]['properties']['comid'])
        except Exception:
            continue
    fail(f'NLDI has no COMID for USGS site {site}; give the NWM feature_id instead')


def point_of(p):
    """(lon, lat) from the step's point ([lon, lat] or 'lon,lat') or latitude/longitude, or None."""
    pt = p.get('point')
    if pt not in (None, '', []):
        v = [float(x) for x in lst(pt)]
        if len(v) != 2:
            fail(f'point must be [lon, lat], got {pt}')
        return v[0], v[1]
    la, lo = p.get('latitude', p.get('lat')), p.get('longitude', p.get('lon'))
    if la not in (None, '') and lo not in (None, ''):
        return float(lo), float(la)
    return None


def geometry_of(p):
    """Shapely geometry (EPSG:4326) from the step's `geometry`: a GeoJSON file path or text, or a
    GeoPackage (a hydrofabric subset: its divides layer, else the first layer), or None."""
    g = p.get('geometry') or p.get('basin')
    if not g:
        return None
    from shapely.geometry import shape
    from shapely.ops import unary_union
    if isinstance(g, str) and g.lower().endswith('.gpkg'):
        import geopandas as gpd
        import pyogrio
        names = [x[0] for x in pyogrio.list_layers(g)]
        gdf = gpd.read_file(g, layer='divides' if 'divides' in names else names[0])
        return unary_union(list(gdf.to_crs(4326).geometry))
    if isinstance(g, str) and not g.lstrip().startswith('{'):
        with open(g, encoding='utf-8') as f:
            g = json.load(f)
    elif isinstance(g, str):
        g = json.loads(g)
    feats = g.get('features') or ([g] if g.get('type') == 'Feature' else [{'geometry': g}])
    return unary_union([shape(f['geometry']) for f in feats])


def bbox_of(p, pad=0.0):
    b = p.get('bbox')
    if b:
        return [float(x) for x in lst(b)]
    geom = geometry_of(p)
    if geom is None:
        fail('The selection is not narrowed in space: give bbox [west, south, east, north], geometry (a GeoJSON '
             'basin or a hydrofabric GeoPackage) or point [lon, lat]')
    w, s, e, n = geom.bounds
    return [w - pad, s - pad, e + pad, n + pad]
