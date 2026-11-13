# Map figure with cartopy (house style, compute/skills/_shared/hydro_style.py). 'file' (or 'points') is:
#   a CF NetCDF grid: one panel per value of its non-spatial dimension (month, scenario, time; up to 12)
#     with shared colour limits; cells where a 'robust' variable is 0 are hatched (low model agreement);
#   a raster (GeoTIFF), shown in lat/lon;
#   a vector file (GeoJSON, shapefile, GeoPackage): polygons and lines drawn, points coloured by value;
#   a CSV of points with lat/lon columns, or joined to a 'sites' table on a shared id column.
# 'variable' or 'value_col' names what to colour, 'label' the colour-bar label, 'outline' a vector file
# (study area, basin) drawn on top. Fields take a sequential scale (YlGnBu for precipitation, viridis
# otherwise); anomalies, changes, trends and signed values a diverging scale centred on zero.
import os
import numpy as np, pandas as pd, xarray as xr
import json as _json
PRECIP = ('pr', 'precip', 'precipitation', 'prcp', 'ppt', 'tp', 'rain')


def files_of(v):
    # a path, a list of paths, or a fetch step's outputs ([{file, ...}]); comma-separated text too
    if v is None or v == '' or v == []:
        return []
    if isinstance(v, str):
        v = _json.loads(v) if v.strip()[:1] == '[' else v.split(',')
    v = v if isinstance(v, list) else [v]
    return [str(x.get('file') or x.get('output_file')) if isinstance(x, dict) else str(x).strip() for x in v if x]


def is_precip(name, da=None):
    n = str(name).lower()
    sn = str((da.attrs if da is not None else {}).get('standard_name', '')).lower()
    return n in PRECIP or n.split('_')[0] in PRECIP or 'precipitation' in sn


def grid_var(ds, want=None):
    # the data variable of a CF NetCDF: the named one, else the only one on time or lat/lon
    if want and want in ds.data_vars:
        return want
    vs = [k for k, d in ds.data_vars.items() if 'time' in d.dims or {'lat', 'lon'} <= set(d.dims) or {'y', 'x'} <= set(d.dims)]
    if len(vs) != 1:
        fail(f"cannot tell which variable to use among {list(ds.data_vars)}; give 'variable'")
    return vs[0]


def series_table(path):
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f'{path} has no date column')
    d[dc] = pd.to_datetime(d[dc], errors='coerce')
    d = d.dropna(subset=[dc]).set_index(dc).sort_index()
    d.index.name = 'time'
    return d[[c for c in d.columns if pd.api.types.is_numeric_dtype(d[c])]]


def unit_step(da):
    # temperature to degC, precipitation fluxes to mm d-1, metres to mm (CF units)
    u = str(da.attrs.get('units', '')).replace(' ', '').lower()
    if u == 'k':
        return (da - 273.15).assign_attrs(da.attrs, units='degC')
    if u in ('kgm-2s-1', 'kg/m2/s', 'kgm**-2s**-1', 'mm/s', 'mms-1'):
        return (da * 86400).assign_attrs(da.attrs, units='mm d-1')
    if u == 'mm/day':
        return da.assign_attrs(units='mm d-1')
    if u == 'm':
        return (da * 1000).assign_attrs(da.attrs, units='mm')
    return da
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import cartopy.crs as ccrs
import cartopy.feature as cfeature
from hydro_style import apply_publication_style, dress_map, finalize_figure, PALETTE

p = inputs()
src = files_of(p.get('file')) or files_of(p.get('points'))
if not src:
    fail("give 'file' (grid, raster, vector or CSV of points) or 'points'")
f = src[0]
ext = os.path.splitext(f)[1].lower()
want = p.get('variable') or p.get('value_col') or p.get('column')
label = p.get('label')
SIGNED = ('anom', 'delta', 'change', 'trend', 'slope', 'bias', 'diff')
apply_publication_style(font_size=14, axes_linewidth=1.5)


def lat_lon_cols(d):
    lc = next((c for c in d.columns if str(c).lower() in ('lat', 'latitude', 'dec_lat_va', 'y')), None)
    oc = next((c for c in d.columns if str(c).lower() in ('lon', 'long', 'longitude', 'dec_long_va', 'x')), None)
    return lc, oc


def scale(values, name, attrs):
    v = np.asarray(values, float)
    v = v[np.isfinite(v)]
    if not v.size:
        fail(f'{name}: no finite values to map')
    signed = any(s in str(name).lower() or s in str(attrs.get('long_name', '')).lower() for s in SIGNED) or (v.min() < 0 < v.max())
    pr = is_precip(str(name).split('_')[0]) or is_precip(str(attrs.get('variable', ''))) or 'precip' in str(attrs.get('long_name', '')).lower()
    if signed:
        m = float(np.nanpercentile(np.abs(v), 98)) or float(np.abs(v).max()) or 1.0
        return dict(cmap=p.get('cmap') or ('BrBG' if pr else 'RdBu_r'), vmin=-m, vmax=m)
    return dict(cmap=p.get('cmap') or ('YlGnBu' if pr else 'viridis'), vmin=float(np.nanpercentile(v, 1)), vmax=float(np.nanpercentile(v, 99)))


def outline(ax):
    path = p.get('outline') or p.get('area')
    if path and isinstance(path, str) and os.path.exists(path):
        import geopandas as gpd
        g = gpd.read_file(path).to_crs(4326)
        ax.add_geometries(g.geometry, crs=ccrs.PlateCarree(), facecolor='none', edgecolor='black', linewidth=1.5)


panels, kind, extent = [], None, None
if ext in ('.nc', '.nc4', '.netcdf'):
    ds = xr.open_dataset(f)
    v = 'delta_median' if want is None and 'delta_median' in ds else grid_var(ds, want) if want is None or want in ds else fail(f"'{want}' is not in {f} ({list(ds.data_vars)})")
    da = unit_step(ds[v])
    da.attrs.setdefault('variable', ds.attrs.get('variable', v))
    robust = ds['robust'] if 'robust' in ds else None
    if 'lon' not in da.dims or 'lat' not in da.dims:
        fail(f'{v} has no lat/lon dimensions ({da.dims})')
    da = da.assign_coords(lon=((da.lon + 180) % 360) - 180).sortby('lon')
    for d in [d for d in da.dims if d not in ('lat', 'lon')]:
        if da.sizes[d] == 1:
            da = da.isel({d: 0})
            robust = robust.isel({d: 0}) if robust is not None and d in robust.dims else robust
    extra = [d for d in da.dims if d not in ('lat', 'lon')]
    if len(extra) > 1:
        fail(f'{v} has more than one non-spatial dimension {extra}; select one first')
    if extra and da.sizes[extra[0]] > 12:
        fail(f'{v} has {da.sizes[extra[0]]} steps along {extra[0]}; map at most 12 (take a climatology or a period mean first)')
    names = {m: n for m, n in zip(range(1, 13), ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])}
    for i in (range(da.sizes[extra[0]]) if extra else [None]):
        a = da.isel({extra[0]: i}) if extra else da
        r = robust.isel({extra[0]: i}) if robust is not None and extra and extra[0] in robust.dims else robust
        key = a[extra[0]].values.item() if extra else None
        title = (names.get(key, str(key)) if extra[0] == 'month' else str(key)[:10]) if extra else None
        panels.append((title, a, r))
    kind = 'grid'
    units = da.attrs.get('units', '')
    label = label or f"{da.attrs.get('long_name') or v} ({units})" if units else (label or str(v))
    sc = scale(da.values, v, da.attrs)
    extent = [float(da.lon.min()), float(da.lon.max()), float(da.lat.min()), float(da.lat.max())]
elif ext in ('.tif', '.tiff', '.vrt'):
    import rioxarray
    da = rioxarray.open_rasterio(f, masked=True).squeeze(drop=True)
    if 'band' in da.dims:
        da = da.isel(band=0)
    da = da.rio.reproject('EPSG:4326').rename(x='lon', y='lat')
    panels.append((None, da, None))
    kind = 'grid'
    label = label or os.path.splitext(os.path.basename(f))[0].replace('_', ' ')
    sc = scale(da.values, label, {})
    extent = [float(da.lon.min()), float(da.lon.max()), float(da.lat.min()), float(da.lat.max())]
else:
    import geopandas as gpd
    if ext == '.csv':
        d = pd.read_csv(f)
        lc, oc = lat_lon_cols(d)
        if lc is None and p.get('sites'):
            s = pd.read_csv(files_of(p.get('sites'))[0]) if str(files_of(p.get('sites'))[0]).lower().endswith('.csv') else pd.DataFrame(gpd.read_file(files_of(p.get('sites'))[0]).drop(columns='geometry'))
            idc = next((c for c in ('site_no', 'site', 'station', 'site_id', 'well_id', 'id') if c in d.columns and c in s.columns), None)
            if idc is None:
                fail('the points and the sites table share no id column (site_no, site, station, site_id, well_id, id)')
            d = d.merge(s.astype({idc: str}), left_on=d[idc].astype(str), right_on=idc, how='left', suffixes=('', '_site'))
            lc, oc = lat_lon_cols(d)
        if lc is None:
            fail(f'{f} has no lat/lon columns; give a sites table with them as "sites"')
        g = gpd.GeoDataFrame(d, geometry=gpd.points_from_xy(d[oc], d[lc]), crs=4326)
    else:
        g = gpd.read_file(f).to_crs(4326)
    panels.append((None, g, None))
    kind = 'vector'
    col = want if want in g.columns else None
    if want and col is None:
        fail(f"'{want}' is not a column of {f} ({', '.join(map(str, g.columns))})")
    sc = scale(g[col].values, col, {}) if col else None
    label = label or (col.replace('_', ' ') if col else None)
    x0, y0, x1, y1 = g.total_bounds
    pad = 0.08 * max(x1 - x0, y1 - y0, 0.05)
    extent = [x0 - pad, x1 + pad, y0 - pad, y1 + pad]

n = len(panels)
ncol = 1 if n == 1 else 2 if n <= 4 else 3 if n <= 9 else 4
nrow = int(np.ceil(n / ncol))
proj = ccrs.LambertConformal(central_longitude=(extent[0] + extent[1]) / 2, central_latitude=(extent[2] + extent[3]) / 2, standard_parallels=(extent[2], extent[3]) if extent[3] - extent[2] > 1 else (33, 45))
fig, axes = plt.subplots(nrow, ncol, figsize=(4.2 * ncol + 1.6, 3.9 * nrow), subplot_kw={'projection': proj}, squeeze=False)
mappable = None
for i, ax in enumerate(axes.flat):
    if i >= n:
        ax.set_visible(False)
        continue
    title, obj, rob = panels[i]
    ax.set_extent(extent, crs=ccrs.PlateCarree())
    if kind == 'grid':
        mappable = ax.pcolormesh(obj.lon, obj.lat, obj.values, transform=ccrs.PlateCarree(), shading='auto', **sc)
        if rob is not None and obj.sizes.get('lat', 0) and float((rob == 0).sum()):
            ax.contourf(obj.lon, obj.lat, (rob.values == 0).astype(float), levels=[0.5, 1.5], colors='none', hatches=['///'], transform=ccrs.PlateCarree())
    else:
        polys = obj[obj.geom_type.isin(['Polygon', 'MultiPolygon'])]
        lines = obj[obj.geom_type.isin(['LineString', 'MultiLineString'])]
        pts = obj[obj.geom_type == 'Point']
        col = want if want in obj.columns else None
        if len(polys):
            if col:
                polys.plot(ax=ax, column=col, transform=ccrs.PlateCarree(), edgecolor='black', linewidth=0.8, **sc)
            else:
                ax.add_geometries(polys.geometry, crs=ccrs.PlateCarree(), facecolor=PALETTE['blue_main'], alpha=0.25, edgecolor=PALETTE['blue_main'], linewidth=1.8)
        if len(lines):
            ax.add_geometries(lines.geometry, crs=ccrs.PlateCarree(), facecolor='none', edgecolor=PALETTE['blue_main'], linewidth=1.0)
        if len(pts):
            if col:
                mappable = ax.scatter(pts.geometry.x, pts.geometry.y, c=pts[col], s=46, edgecolor='black', linewidth=0.6, transform=ccrs.PlateCarree(), zorder=3, **sc)
            else:
                ax.scatter(pts.geometry.x, pts.geometry.y, s=40, color=PALETTE['red_strong'], edgecolor='black', linewidth=0.6, transform=ccrs.PlateCarree(), zorder=3,
                           label=p.get('points_label') or 'sites')
        if col and len(polys) and mappable is None:
            mappable = plt.cm.ScalarMappable(cmap=sc['cmap'], norm=plt.Normalize(sc['vmin'], sc['vmax']))
    ax.add_feature(cfeature.STATES.with_scale('10m'), linewidth=0.5, edgecolor='0.4')
    ax.add_feature(cfeature.COASTLINE.with_scale('10m'), linewidth=0.6)
    outline(ax)
    # gridlines on every panel; scale bar and north arrow on the first; the legend below the last
    dress_map(ax, left=(i % ncol == 0), bottom=(i // ncol == nrow - 1 or i + ncol >= n), n=2 if ncol > 1 else 3, xpadding=6, ypadding=6,
              scale_bar=(i == 0), north_arrow=(i == 0), legend=('right' if mappable is None else 'below') if i == n - 1 else None)
    if title:
        ax.set_title(title, fontsize=13)
if mappable is not None:
    cb = fig.colorbar(mappable, ax=[a for a in axes.flat if a.get_visible()], shrink=0.85 if nrow > 1 else 0.9, pad=0.08)
    cb.set_label(label or 'value')
name = str(p.get('output_name') or f'map_{os.path.splitext(os.path.basename(f))[0]}')
path = out(f'{name}.png')
written = finalize_figure(fig, path, bbox_inches='tight')
complete({'output_file': written[0], 'figure': written[0], 'outputs': written, 'panels': n, 'source': f, 'colour_scale': (sc or {}).get('cmap'),
          'limits': [round((sc or {}).get('vmin', np.nan), 4), round((sc or {}).get('vmax', np.nan), 4)] if sc else None, 'label': label,
          'hatched': 'cells with model agreement below the threshold' if any(r is not None for _, _, r in panels) else None})
