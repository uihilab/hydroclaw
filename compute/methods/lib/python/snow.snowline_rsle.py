# Regional snow-line elevation (RSLE; Krajci et al. 2014, J. Hydrol. 519, 1769-1778): for each
# snow map, the RSLE is the elevation Z that minimizes the number of snow-covered pixels below Z
# plus the number of snow-free land pixels at or above Z. Images whose cloud (or no-data) fraction
# exceeds max_cloud_fraction, or that hold fewer than min_snow_pixels snow pixels, are skipped,
# as the paper thresholds cloud cover and snow-pixel count (its threshold values are parameters
# here). When several elevations tie, their mean is reported.
# Inputs: path = NetCDF snow map over time, either snow_cover_fraction (0-1; snow where >=
# snow_threshold) or MODIS NDSI_Snow_Cover (NDSI x 100, flags above 100 count as cloud; snow where
# NDSI >= ndsi_threshold, 0.4 as in the MODIS binary algorithm); dem = NetCDF or GeoTIFF elevation
# on the same or an overlapping grid (resampled to the snow grid by nearest neighbour).
import numpy as np
import pandas as pd
import xarray as xr

p = inputs()
ds = xr.open_dataset(p.get('path') or fail("input 'path' (snow maps) is missing"))
if 'snow_cover_fraction' in ds:
    sc, kind = ds['snow_cover_fraction'], 'fraction'
elif 'NDSI_Snow_Cover' in ds:
    sc, kind = ds['NDSI_Snow_Cover'], 'ndsi'
else:
    fail(f"the snow maps hold neither snow_cover_fraction nor NDSI_Snow_Cover (variables: {list(ds.data_vars)})")
dpath = p.get('dem') or fail("input 'dem' is missing")
if str(dpath).lower().endswith(('.tif', '.tiff')):
    import rioxarray  # noqa: F401
    dem = xr.open_dataarray(dpath, engine='rasterio').squeeze(drop=True)
else:
    dd = xr.open_dataset(dpath)
    dem = dd[next(v for v in dd.data_vars if v.lower() in ('elevation', 'data', 'dem', 'band_data') or 'elev' in v.lower())].squeeze(drop=True)
ydim, xdim = sc.dims[-2], sc.dims[-1]
if dem.dims[-2:] != (ydim, xdim):
    dem = dem.rename({dem.dims[-2]: ydim, dem.dims[-1]: xdim})
dem = dem.interp({ydim: sc[ydim], xdim: sc[xdim]}, method='nearest')
z = dem.to_numpy().astype(float).ravel()
land = np.isfinite(z)
if land.sum() < 100:
    fail('the DEM covers fewer than 100 pixels of the snow grid')
thr = float(p.get('snow_threshold') or 0.5)
nthr = float(p.get('ndsi_threshold') or 0.4)
max_cloud = float(p.get('max_cloud_fraction') if p.get('max_cloud_fraction') is not None else 0.2)
min_snow = int(p.get('min_snow_pixels') or 10)


def rsle(zv, snow):
    order = np.argsort(zv)
    zs, ss = zv[order], snow[order].astype(int)
    cand = np.unique(zs)
    # snow pixels strictly below each candidate, snow-free pixels at or above it
    below_snow = np.searchsorted(zs, cand, side='left')
    cum_snow = np.concatenate([[0], np.cumsum(ss)])
    snow_below = cum_snow[below_snow]
    free_above = (len(zs) - below_snow) - (cum_snow[-1] - snow_below)
    cost = snow_below + free_above
    best = cand[cost == cost.min()]
    return float(best.mean()), int(cost.min())


def brute(zv, snow, cands):
    costs = [int(((zv < c) & snow).sum() + ((zv >= c) & ~snow).sum()) for c in cands]
    return float(np.mean([c for c, k in zip(cands, costs) if k == min(costs)])), min(costs)


rows, check = [], None
times = sc['time'].values if 'time' in sc.dims else [None]
for t in times:
    a = (sc.sel(time=t) if t is not None else sc).to_numpy().astype(float).ravel()
    if kind == 'ndsi':
        valid = np.isfinite(a) & (a <= 100)
        snow = valid & (a >= nthr * 100)
    else:
        valid = np.isfinite(a)
        snow = valid & (a >= thr)
    use = land & valid
    cloud = 1 - use.sum() / land.sum()
    row = {'date': pd.Timestamp(t).strftime('%Y-%m-%d') if t is not None else '', 'cloud_fraction': round(float(cloud), 3),
           'snow_pixels': int((snow & land).sum()), 'land_pixels': int(use.sum())}
    if cloud > max_cloud or row['snow_pixels'] < min_snow:
        row.update(snow_line_elevation_m=np.nan, misclassified_pixels=np.nan, skipped=True)
    else:
        e, c = rsle(z[use], snow[use])
        row.update(snow_line_elevation_m=round(e, 1), misclassified_pixels=c, skipped=False)
        if check is None:
            # independent check on the first image: brute-force count over every candidate elevation
            be, bc = brute(z[use], snow[use], np.unique(z[use]))
            check = {'date': row['date'], 'vectorized_m': round(e, 1), 'brute_force_m': round(be, 1), 'same_minimum': bc == c}
    rows.append(row)
res = pd.DataFrame(rows)
path = out('snowline_elevation.csv')
res.to_csv(path, index=False)
ok = res[~res.skipped]
complete({'output_file': path, 'images': len(res), 'images_used': len(ok), 'input': kind, 'max_cloud_fraction': max_cloud,
          'min_snow_pixels': min_snow, 'snow_rule': f'NDSI >= {nthr}' if kind == 'ndsi' else f'fraction >= {thr}',
          'mean_rsle_m': float(ok.snow_line_elevation_m.mean()) if len(ok) else None, 'check': check,
          'dem_range_m': [float(np.nanmin(z)), float(np.nanmax(z))], 'method': 'Krajci et al. (2014) RSLE'})
