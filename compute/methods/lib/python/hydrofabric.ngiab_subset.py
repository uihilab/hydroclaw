# HydroClaw library script: NextGen hydrofabric v2.2 subset upstream of a USGS gauge (capability
# fetch.hydrofabric, method hydrofabric.ngiab_subset), the subset the NGIAB data preprocessor makes
# (ngiab-prep --input gage-<site> --subset), read by range from the CONUS GeoPackage instead of
# downloading it (about 4.9 GB).
#
# Source: the CIROH community copy of the v2.2 CONUS NextGen GeoPackage that the NGIAB data
# preprocessor uses (s3://communityhydrofabric/hydrofabrics/community/conus_nextgen.gpkg, public).
# It carries B-tree indexes on hydrolocations.hl_uri, network.id and network.toid, divides.divide_id,
# flowpaths.id, nexus.id, divide-attributes.divide_id, flowpath-attributes.id and pois.id, so SQLite
# (apsw, with a read-only virtual file system that serves each page read as an HTTP Range request,
# 64 KB blocks, cached) touches only the index and table pages of the gauge's basin.
#
# Procedure: hydrolocations row with hl_uri = gages-<site> (or flowpath-attributes.gage = <site>)
# gives the gauge flowpath (wb-*); every upstream id is collected through network.toid, level by
# level; the gauge flowpath's downstream nexus is kept as the outlet. The rows of divides, flowpaths,
# nexus, network, divide-attributes, flowpath-attributes, flowpath-attributes-ml, pois, hydrolocations
# and lakes for those ids are written, with their columns as stored, to a subset GeoPackage (spatial
# layers in the source CRS with an R-tree). Inputs: site (USGS gauge number). Params: version (2.2),
# source_url (another copy of the same GeoPackage). Output: the subset GeoPackage; outputs: divides
# GeoJSON (EPSG:4326), divide-attributes and flowpath-attributes CSV, summary JSON.
import json
import urllib.request
import uuid
from pathlib import Path

import apsw
import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely
from hydroclaw import inputs, out, emit, complete, fail
from range_read import meter

p = inputs()
site = str(p.get('site') or p.get('gage') or '').strip()
for pre in ('USGS-', 'gages-', 'gage-'):
    site = site.replace(pre, '')
if not site.isdigit():
    fail(f"site must be a USGS gauge number such as 01589330, got '{p.get('site')}'")
version = str(p.get('version') or '2.2')
if version not in ('2.2', 'v2.2'):
    fail(f'hydrofabric version {version} is not served here; the CONUS NextGen GeoPackage is v2.2')
URL = str(p.get('source_url') or 'https://communityhydrofabric.s3.us-east-1.amazonaws.com/hydrofabrics/community/conus_nextgen.gpkg')
BLOCK = 1 << 16


def http(lo=None, hi=None, method='GET'):
    h = {'Range': f'bytes={lo}-{hi - 1}'} if lo is not None else {}
    req = urllib.request.Request(URL, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read() if method == 'GET' else r.headers


try:
    SIZE = int(http(method='HEAD')['Content-Length'])
except Exception as e:
    fail(f'cannot reach the hydrofabric GeoPackage {URL}: {e}')
cache = {}


class RangeFile:
    def __init__(self, *a):
        pass

    def xRead(self, n, off):
        b0, b1 = off // BLOCK, (off + n - 1) // BLOCK
        miss = [b for b in range(b0, b1 + 1) if b not in cache]
        if miss:
            lo, hi = miss[0] * BLOCK, min(SIZE, (miss[-1] + 1) * BLOCK)
            data = http(lo, hi)
            meter.add(len(data))
            for i, b in enumerate(range(miss[0], miss[-1] + 1)):
                cache[b] = data[i * BLOCK:(i + 1) * BLOCK]
        buf = b''.join(cache[b] for b in range(b0, b1 + 1))
        s = off - b0 * BLOCK
        return buf[s:s + n].ljust(n, b'\0')

    def xFileSize(self):
        return SIZE

    def xClose(self): pass
    def xLock(self, level): pass
    def xUnlock(self, level): pass
    def xCheckReservedLock(self): return False
    def xFileControl(self, op, ptr): return False
    def xSectorSize(self): return 4096
    def xDeviceCharacteristics(self): return 0
    def xSync(self, flags): pass


class RangeVFS(apsw.VFS):
    def __init__(self, name):
        super().__init__(name, '')

    def xOpen(self, name, flags):
        flags[1] = apsw.SQLITE_OPEN_READONLY
        return RangeFile()

    def xAccess(self, name, flags):
        return False

    def xFullPathname(self, name):
        return name


vname = 'hf' + uuid.uuid4().hex[:8]
vfs = RangeVFS(vname)
db = apsw.Connection('file:conus_nextgen.gpkg?immutable=1', vfs=vname, flags=apsw.SQLITE_OPEN_READONLY | apsw.SQLITE_OPEN_URI)
tables = {r[0]: r[1] for r in db.execute("select name, sql from sqlite_master where type = 'table'")}


def cols(t):
    return [r[1] for r in db.execute(f'pragma table_info("{t}")')]


def rows(t, key, values, extra=''):
    """Rows of table t whose key is in values (index lookups, 500 keys per query)."""
    if t not in tables:
        return None
    c = cols(t)
    vals = sorted(set(v for v in values if v is not None))
    got = []
    for i in range(0, len(vals), 500):
        part = vals[i:i + 500]
        got += list(db.execute(f'select * from "{t}" where "{key}" in ({",".join("?" * len(part))}){extra}', part))
    return pd.DataFrame(got, columns=c)


# ---- gauge flowpath ----
hl = rows('hydrolocations', 'hl_uri', [f'gages-{site}'])
start = sorted(set(hl['id'].dropna())) if hl is not None and len(hl) else []
how = 'hydrolocations.hl_uri'
if not start:
    fa = rows('flowpath-attributes', 'gage', [site])
    start = sorted(set(fa['id'].dropna())) if fa is not None and len(fa) else []
    how = 'flowpath-attributes.gage'
start = [s for s in start if str(s).startswith('wb-')]
if not start:
    fail(f'USGS {site} is not a hydrolocation of the v2.2 hydrofabric (no hl_uri gages-{site} and no flowpath-attributes gage {site})')
if len(start) > 1:
    fail(f'USGS {site} maps to several flowpaths {start}; the subset needs one outlet')
outlet_wb = start[0]
emit(type='progress', message=f'USGS {site}: outlet flowpath {outlet_wb} ({how}); walking the network upstream')

# ---- upstream walk through network.toid ----
ids, frontier = {outlet_wb}, [outlet_wb]
while frontier:
    up = rows('network', 'toid', frontier)
    new = sorted(set(up['id'].dropna()) - ids)
    ids.update(new)
    frontier = new
net = rows('network', 'id', ids)
down = net.loc[net['id'] == outlet_wb, 'toid'].dropna().unique().tolist()
outlet_nex = down[0] if down else None
wbs = sorted(i for i in ids if i.startswith('wb-'))
nexs = sorted(set(i for i in ids if not i.startswith('wb-')) | ({outlet_nex} if outlet_nex else set()))
cats = sorted(set(net['divide_id'].dropna()) | {w.replace('wb-', 'cat-') for w in wbs})
emit(type='progress', message=f'{len(wbs)} flowpaths, {len(cats)} divides, {len(nexs)} nexus upstream of USGS {site}')

# ---- layers ----
srs = {r[0]: (r[1], r[2]) for r in db.execute('select c.table_name, s.organization, s.organization_coordsys_id from gpkg_geometry_columns c join gpkg_spatial_ref_sys s on c.srs_id = s.srs_id')}
gcol = {r[0]: r[1] for r in db.execute('select table_name, column_name from gpkg_geometry_columns')}
plan = [('divides', 'divide_id', cats), ('flowpaths', 'id', wbs), ('nexus', 'id', nexs), ('network', 'id', ids),
        ('divide-attributes', 'divide_id', cats), ('flowpath-attributes', 'id', wbs), ('flowpath-attributes-ml', 'id', wbs),
        ('pois', 'id', wbs), ('hydrolocations', 'id', wbs)]
layers = {}
for t, key, vals in plan:
    d = rows(t, key, vals)
    if d is None:
        continue
    layers[t] = d.drop(columns=['fid'], errors='ignore')
if 'lakes' in tables and 'pois' in layers and len(layers['pois']):
    lk = rows('lakes', 'poi_id', layers['pois']['poi_id'].dropna().astype(int).tolist())
    if lk is not None and len(lk):
        layers['lakes'] = lk.drop(columns=['fid'], errors='ignore')
missing = sorted(set(cats) - set(layers['divides']['divide_id']))
if missing:
    fail(f'{len(missing)} divides of the network are not in the divides layer (first: {missing[:5]})')


def to_geo(blob, table):
    """Shapely geometry from GeoPackage binary (header, envelope, WKB), a SpatiaLite blob or plain WKB."""
    if blob is None:
        return None
    b = bytes(blob)
    offs = [0]
    if len(b) > 40 and b[0] == 0 and b[38] == 0x7C and b[-1] == 0xFE:
        # SpatiaLite blob (the release's hydrolocations layer): endian, SRID, MBR, 0x7C, class + WKB body, 0xFE
        b, offs = b[1:2] + b[39:-1], [0]
    elif b[:2] == b'GP':
        env = (b[3] >> 1) & 7
        offs = [8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get(env, 0), 8, 40, 56, 72]
    for o in offs:
        try:
            return shapely.from_wkb(b[o:])
        except Exception:
            continue
    fail(f'{table}: a geometry is neither GeoPackage binary nor WKB (first bytes {b[:24].hex()})')


gpkg = Path(out(f'hydrofabric_gages-{site}_v2.2.gpkg'))
gpkg.unlink(missing_ok=True)
written = {}
for t, d in layers.items():
    if t in gcol and gcol[t] in d.columns:
        org, code = srs[t]
        geom = [to_geo(x, t) for x in d[gcol[t]]]
        g = gpd.GeoDataFrame(d.drop(columns=[gcol[t]]), geometry=geom, crs=f'{org}:{code}')
        g.to_file(gpkg, layer=t, driver='GPKG')
    else:
        pyogrio.write_dataframe(d, gpkg, layer=t, driver='GPKG')
    written[t] = int(len(d))

div = gpd.read_file(gpkg, layer='divides')
area = float(div['areasqkm'].sum()) if 'areasqkm' in div else float(div.to_crs(5070).area.sum() / 1e6)
gj = out(f'hydrofabric_gages-{site}_divides.geojson')
div.to_crs(4326).to_file(gj, driver='GeoJSON')
da_csv = out('divide_attributes.csv')
layers['divide-attributes'].to_csv(da_csv, index=False)
fa_csv = out('flowpath_attributes.csv')
layers['flowpath-attributes'].to_csv(fa_csv, index=False)
gauge = layers['hydrolocations'][layers['hydrolocations'].get('hl_uri', pd.Series(dtype=str)) == f'gages-{site}'] if 'hydrolocations' in layers else None
summary = {'site': site, 'outlet_flowpath': outlet_wb, 'outlet_nexus': outlet_nex, 'found_by': how,
           'layers': written, 'divides': len(cats), 'flowpaths': len(wbs), 'nexus': len(nexs), 'area_km2': round(area, 3),
           'crs': ':'.join(map(str, srs.get('divides', ('', '')))), 'vpuid': sorted(set(net['vpuid'].dropna())) if 'vpuid' in net else None,
           'divide_attribute_columns': [c for c in layers['divide-attributes'].columns],
           'source': URL, 'hydrofabric_version': '2.2'}
sp = out('hydrofabric_summary.json')
Path(sp).write_text(json.dumps(summary, indent=2), encoding='utf-8')
complete({'output_file': str(gpkg), 'outputs': {'divides_geojson': gj, 'divide_attributes': da_csv, 'flowpath_attributes': fa_csv, 'summary': sp},
          **{k: v for k, v in summary.items() if k != 'divide_attribute_columns'},
          'function': 'range-read subset of conus_nextgen.gpkg (apsw HTTP Range VFS), same selection as ngiab-prep --subset',
          **meter.record()})
