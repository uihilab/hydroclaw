# Grid values at points: nearest grid cell (xarray .sel(method='nearest')) or bilinear
# interpolation of the four surrounding cells (.interp). Grids with 2-D latitude and longitude
# (projected, e.g. Daymet) use the nearest cell by great-circle distance. Points come from a CSV
# (one row per point, or a station table with one row per date) or a GeoJSON of points; a point
# whose nearest cell centre is more than 1.5 cell widths away lies outside the grid and is left
# out. Writes a long table like a station file: date, station, lat, lon, value.
import numpy as np
import pandas as pd
import xarray as xr

p = inputs()
src = p.get('path') or fail("input 'path' (grid) is missing")
pts_src = p.get('points') or fail("input 'points' (stations) is missing")
method = str(p.get('method', 'nearest')).lower()
if method not in ('nearest', 'bilinear'):
    fail("method must be 'nearest' or 'bilinear'")
ds = xr.open_zarr(src) if str(src).endswith('.zarr') else xr.open_dataset(src)
vars_ = [v for v in ds.data_vars if ds[v].ndim >= 2 and v.lower() not in ('crs', 'lat_bnds', 'lon_bnds', 'time_bnds', 'spatial_ref')]
want = p.get('variable') or p.get('variables')
if want:
    want = [want] if isinstance(want, str) else list(want)
    vars_ = [v for v in vars_ if v in want] or fail(f'none of {want} in the grid ({list(ds.data_vars)})')
if not vars_:
    fail(f'no gridded variable in {list(ds.data_vars)}')

if str(pts_src).lower().endswith(('.geojson', '.json', '.gpkg', '.shp')):
    import geopandas as gpd
    g = gpd.read_file(pts_src).to_crs(4326)
    idc = next((c for c in g.columns if str(c).lower() in ('station', 'site', 'site_no', 'id', 'name')), None)
    pts = pd.DataFrame({'station': g[idc].astype(str) if idc else [str(i) for i in range(len(g))], 'lat': g.geometry.y, 'lon': g.geometry.x})
    idname = 'station'
else:
    t = pd.read_csv(pts_src)
    low = {str(c).lower(): c for c in t.columns}
    la = low.get('lat') or low.get('latitude')
    lo = low.get('lon') or low.get('longitude')
    if not la or not lo:
        fail('the points file needs lat and lon columns')
    idname = next((low[k] for k in ('station', 'site', 'site_no', 'station_id', 'id') if k in low), None)
    pts = t[[c for c in (idname, la, lo) if c]].drop_duplicates(subset=[idname] if idname else [la, lo])
    pts = pts.rename(columns={la: 'lat', lo: 'lon'})
    if not idname:
        idname = 'station'
        pts['station'] = [f'p{i + 1}' for i in range(len(pts))]
    pts = pts.rename(columns={idname: 'station'})
pts = pts.dropna(subset=['lat', 'lon']).reset_index(drop=True)
pts['station'] = pts['station'].astype(str)

da0 = ds[vars_[0]]
names = {c.lower(): c for c in list(ds.coords) + list(ds.dims)}
latn = next((names[k] for k in ('lat', 'latitude', 'y') if k in names and ds[names[k]].ndim >= 1 and (k != 'y' or float(np.nanmax(np.abs(ds[names[k]].values))) <= 90)), None)
lonn = next((names[k] for k in ('lon', 'longitude', 'x') if k in names and ds[names[k]].ndim >= 1 and (k != 'x' or float(np.nanmax(np.abs(ds[names[k]].values))) <= 360)), None)
tname = next((c for c in da0.dims if c.lower() in ('time', 'day', 'date', 't')), None)
if latn is None or lonn is None:
    fail(f'no latitude/longitude coordinates in the grid (coordinates: {list(ds.coords)})')
LAT, LON = ds[latn], ds[lonn]
plon = pts['lon'].to_numpy(float)
if float(np.nanmax(LON.values)) > 180 and (plon < 0).any():
    plon = np.where(plon < 0, plon + 360, plon)
plat = pts['lat'].to_numpy(float)


def gc_km(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.deg2rad, (la1, lo1, la2, lo2))
    h = np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(h))


pi = xr.DataArray(np.arange(len(pts)), dims='point')
if LAT.ndim == 1 and LON.ndim == 1:
    dlat = float(np.nanmedian(np.abs(np.diff(LAT.values)))) if LAT.size > 1 else 0.1
    dlon = float(np.nanmedian(np.abs(np.diff(LON.values)))) if LON.size > 1 else 0.1
    sel = ds[vars_].sel({latn: xr.DataArray(plat, dims='point'), lonn: xr.DataArray(plon, dims='point')}, method='nearest')
    clat, clon = sel[latn].values, sel[lonn].values
    inside = (np.abs(clat - plat) <= 1.5 * dlat) & (np.abs(clon - plon) <= 1.5 * dlon)
    if method == 'bilinear':
        sel = ds[vars_].interp({latn: xr.DataArray(plat, dims='point'), lonn: xr.DataArray(plon, dims='point')})
else:
    if method == 'bilinear':
        fail('bilinear extraction needs a regular latitude-longitude grid; this grid has 2-D coordinates, use nearest')
    ydim, xdim = LAT.dims
    flat_la, flat_lo = LAT.values.ravel(), LON.values.ravel()
    k = np.array([np.nanargmin(gc_km(a, b, flat_la, flat_lo)) for a, b in zip(plat, plon)])
    iy, ix = np.unravel_index(k, LAT.shape)
    sel = ds[vars_].isel({ydim: xr.DataArray(iy, dims='point'), xdim: xr.DataArray(ix, dims='point')})
    clat, clon = flat_la[k], flat_lo[k]
    step = np.nanmedian(gc_km(LAT.values[:, :-1], LON.values[:, :-1], LAT.values[:, 1:], LON.values[:, 1:]))
    inside = gc_km(plat, plon, clat, clon) <= 1.5 * step
pts['cell_lat'], pts['cell_lon'] = clat, clon
pts['distance_km'] = np.round(gc_km(plat, plon, clat, clon), 3)


def colname(v):
    u = str(ds[v].attrs.get('units', '')).lower().replace(' ', '')
    if v.lower() in ('pr', 'prcp', 'precip', 'precipitation', 'tp', 'precipitation_amount') and u.startswith('mm'):
        return 'precip_mm'
    return v


frames = []
for i in np.flatnonzero(inside):
    one = sel.isel(point=int(i))
    if tname:
        f = one.to_dataframe()[vars_].reset_index()
        f = f.rename(columns={tname: 'date'})
        f['date'] = pd.to_datetime(f['date'].astype(str).str[:10]).dt.strftime('%Y-%m-%d')
    else:
        f = pd.DataFrame({v: [float(one[v])] for v in vars_})
    f.insert(1 if tname else 0, idname, pts.station[i])
    f.insert(2 if tname else 1, 'lat', pts.lat[i])
    f.insert(3 if tname else 2, 'lon', pts.lon[i])
    frames.append(f[[c for c in f.columns if c in ('date', idname, 'lat', 'lon') or c in vars_]])
if not frames:
    fail('no point lies inside the grid')
res = pd.concat(frames, ignore_index=True).rename(columns={v: colname(v) for v in vars_})
path = out('at_points.csv')
res.to_csv(path, index=False)
outside = pts.station[~inside].tolist()
complete({'output_file': str(path), 'method': method, 'variables': {v: colname(v) for v in vars_}, 'points': int(inside.sum()),
          'outside_grid': outside, 'rows': len(res), 'max_distance_km': float(pts.distance_km[inside].max()),
          'units': {colname(v): ds[v].attrs.get('units') for v in vars_}})
