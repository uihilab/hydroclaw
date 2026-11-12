#!/usr/bin/env python3
"""
hydro-animate-raster/run.py
Animation of a gridded field over time: flood depth from hydro-flood-simulation, snow cover,
NDVI composites, land cover across survey years. One colour scale for every frame, so the
frames can be compared. Nothing is interpolated between frames; each frame is a time in the data.

Params (SKILL_PARAM_* or HYDROCLAW_INPUTS):
  FILE (or PATH)   the frames: a multi-band GeoTIFF (one band per time), a NetCDF/Zarr with a
                   time dimension, or several single-band GeoTIFFs (a list, a folder or a glob)
  FILES            the frames as a list of GeoTIFFs (instead of FILE)
  VARIABLE         NetCDF variable (default: the only variable with a time dimension)
  LABELS           frame labels (default: band descriptions, NetCDF times, or dates in file names)
  MODE             values (default) | change (difference from the first frame) | classes
                   (categorical values such as land cover; NLCD codes get NLCD colours and names)
  QUANTITY         unit quantity of the values (water_depth, depth, temperature, elevation, ...),
                   shown in the study's units; SI_UNIT names the SI unit the data are in when it
                   is not the quantity's own (e.g. m for a depth quantity)
  NAME             name of the variable for the colour bar (default: VARIABLE or "Value")
  BASEMAP          DEM GeoTIFF drawn as a hillshade under the frames
  MASK_BELOW       values at or below this (in the data's units) are not drawn (e.g. 0.05 m depth)
  CMAP, VMIN, VMAX colour map and limits (default limits: 2nd and 98th percentiles of all frames)
  FPS              frames per second (default 6)
  MAX_FRAMES       frames kept, evenly spaced (default 150)
  OUTPUT_DIR       default Analysis/outputs/animation
"""
import glob
import json
import os
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
import hydroclaw  # noqa: E402  (installs the figure checks)
from hydroclaw import complete, fail, inputs  # noqa: E402
import units  # noqa: E402

P = inputs()


def param(key, default=None, cast=None):
    v = P.get(key.lower())
    if v is None:
        v = os.environ.get(f'SKILL_PARAM_{key}')
    if v is None or v == '':
        return default
    if cast:
        try:
            return cast(v)
        except (TypeError, ValueError):
            fail(f'{key.lower()} must be {cast.__name__}, got {v!r}')
    return v


# NLCD legend (Anderson Level II as used by MRLC), colours from the MRLC product legend.
NLCD = {11: ('Open water', '#466b9f'), 12: ('Perennial ice/snow', '#d1def8'), 21: ('Developed, open space', '#dec5c5'),
        22: ('Developed, low intensity', '#d99282'), 23: ('Developed, medium intensity', '#eb0000'),
        24: ('Developed, high intensity', '#ab0000'), 31: ('Barren land', '#b3ac9f'), 41: ('Deciduous forest', '#68ab5f'),
        42: ('Evergreen forest', '#1c5f2c'), 43: ('Mixed forest', '#b5c58f'), 51: ('Dwarf scrub', '#af963c'),
        52: ('Shrub/scrub', '#ccb879'), 71: ('Grassland/herbaceous', '#dfdfc2'), 72: ('Sedge/herbaceous', '#d1d182'),
        73: ('Lichens', '#a3cc51'), 74: ('Moss', '#82ba9e'), 81: ('Pasture/hay', '#dcd939'), 82: ('Cultivated crops', '#ab6c28'),
        90: ('Woody wetlands', '#b8d9eb'), 95: ('Emergent herbaceous wetlands', '#6c9fb8')}

DATE = re.compile(r'(?<!\d)((?:19|20)\d{2})(?:[-_]?(0[1-9]|1[0-2])(?:[-_]?(0[1-9]|[12]\d|3[01]))?)?(?!\d)')


def date_in(name):
    m = DATE.search(Path(name).stem)
    return '-'.join(x for x in m.groups() if x) if m else None


def frame_paths():
    files = P.get('files')
    src = param('FILE') or param('PATH')
    if isinstance(files, str):
        files = json.loads(files) if files.strip().startswith('[') else [files]
    if not files and isinstance(src, list):
        files = src
    if not files and isinstance(src, str) and src.strip().startswith('['):
        files = json.loads(src)
    if not files and isinstance(src, str):
        if any(c in src for c in '*?['):
            files = glob.glob(src)
        elif Path(src).is_dir():
            files = [str(p) for p in Path(src).iterdir() if p.suffix.lower() in ('.tif', '.tiff')]
    if files:
        files = [str(f) for f in files]
        missing = [f for f in files if not Path(f).exists()]
        if missing:
            fail(f'frame files not found: {missing[:5]}')
        if len(files) < 2:
            fail('an animation needs at least two frames; give a multi-band GeoTIFF, a NetCDF with time, or two or more GeoTIFFs')
        dated = [date_in(f) for f in files]
        key = (lambda i: (dated[i], files[i])) if all(dated) else (lambda i: files[i])
        order = sorted(range(len(files)), key=key)
        return [files[i] for i in order], [dated[i] or Path(files[i]).stem for i in order]
    if not src:
        fail('file is required: a multi-band GeoTIFF, a NetCDF with a time dimension, or a list of GeoTIFFs')
    if not Path(src).exists():
        fail(f'file not found: {src}')
    return src, None


def read_tifs(files, labels):
    import rasterio
    from rasterio.warp import Resampling, reproject
    with rasterio.open(files[0]) as d:
        tr, crs, h, w = d.transform, d.crs, d.height, d.width
        nearest = np.issubdtype(np.dtype(d.dtypes[0]), np.integer)
    frames = np.full((len(files), h, w), np.nan, dtype='float64')
    for i, f in enumerate(files):
        with rasterio.open(f) as d:
            if (d.transform, d.crs, d.height, d.width) == (tr, crs, h, w):
                frames[i] = d.read(1, masked=True).astype('float64').filled(np.nan)
            else:  # put every frame on the first frame's grid
                reproject(rasterio.band(d, 1), frames[i], dst_transform=tr, dst_crs=crs, dst_nodata=np.nan,
                          resampling=Resampling.nearest if nearest else Resampling.bilinear)
    return frames, labels, tr, crs


def read_multiband(path):
    import rasterio
    with rasterio.open(path) as d:
        if d.count < 2:
            fail(f'{path} has one band; give one band per time, a NetCDF with time, or several GeoTIFFs')
        frames = d.read(masked=True).astype('float64').filled(np.nan)
        labels = [x or f'Frame {i + 1}' for i, x in enumerate(d.descriptions)]
        return frames, labels, d.transform, d.crs


def read_netcdf(path):
    try:
        import xarray as xr
    except ImportError:
        fail('reading NetCDF or Zarr needs xarray in the HydroClaw environment')
    ds = xr.open_zarr(path) if str(path).rstrip('/').endswith('.zarr') else xr.open_dataset(path)
    var = param('VARIABLE')
    tdims = lambda v: [d for d in ds[v].dims if d in ('time', 't') or np.issubdtype(ds[v][d].dtype, np.datetime64)]
    if var is None:
        cands = [v for v in ds.data_vars if tdims(v) and ds[v].ndim == 3]
        if len(cands) != 1:
            fail(f'name the variable to animate (variable); candidates with a time dimension: {cands or list(ds.data_vars)}')
        var = cands[0]
    if var not in ds:
        fail(f'variable {var!r} not in {path}; it has {list(ds.data_vars)}')
    da = ds[var].squeeze(drop=True)
    td = tdims(var)
    if len(td) != 1 or da.ndim != 3:
        fail(f'{var} must have one time dimension and two spatial dimensions, it has {da.dims}')
    ydim, xdim = [d for d in da.dims if d != td[0]]
    da = da.transpose(td[0], ydim, xdim)
    x, y = da[xdim].values.astype(float), da[ydim].values.astype(float)
    frames = da.values.astype('float64')
    if y[0] < y[-1]:  # north up
        frames, y = frames[:, ::-1, :], y[::-1]
    from rasterio.transform import from_origin
    dx, dy = abs(x[1] - x[0]), abs(y[0] - y[1])
    tr = from_origin(x.min() - dx / 2, y.max() + dy / 2, dx, dy)
    crs = None
    try:
        import rioxarray  # noqa: F401
        crs = da.rio.crs
    except Exception:
        pass
    if crs is None and xdim.lower().startswith('lon'):
        crs = 'EPSG:4326'
    if crs is None:
        fail(f'{path} has no CRS; write one (rioxarray) or use lat/lon coordinates')
    t = da[td[0]].values
    if np.issubdtype(t.dtype, np.datetime64):
        step = np.diff(t).min() if len(t) > 1 else np.timedelta64(1, 'D')
        fmt = '%Y-%m-%d %H:%M' if step < np.timedelta64(1, 'D') else '%Y-%m-%d' if step < np.timedelta64(28, 'D') else '%Y-%m'
        import pandas as pd
        labels = [pd.Timestamp(v).strftime(fmt) for v in t]
    else:
        labels = [str(v) for v in t]
    units_attr = da.attrs.get('units')
    return frames, labels, tr, crs, var, units_attr


def main():
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    import rasterio
    from matplotlib.animation import FFMpegWriter
    from matplotlib.colors import BoundaryNorm, LightSource, ListedColormap
    from matplotlib.patches import Patch
    from rasterio.crs import CRS

    mode = (param('MODE', 'values') or 'values').lower()
    if mode not in ('values', 'change', 'classes'):
        fail('mode must be values, change or classes')
    src, labels = frame_paths()
    var_units = None
    variable = param('VARIABLE')
    if isinstance(src, list):
        frames, labels, tr, crs = read_tifs(src, labels)
    elif Path(src).suffix.lower() in ('.nc', '.nc4', '.cdf', '.zarr') or str(src).rstrip('/').endswith('.zarr'):
        frames, labels, tr, crs, variable, var_units = read_netcdf(src)
    else:
        frames, labels, tr, crs = read_multiband(src)
    given = param('LABELS')
    if given:
        given = json.loads(given) if isinstance(given, str) else given
        if len(given) != len(frames):
            fail(f'labels has {len(given)} entries for {len(frames)} frames')
        labels = [str(x) for x in given]
    if not np.isfinite(frames).any():
        fail('every frame is empty (no finite values)')

    n_all = len(frames)
    keep = np.unique(np.linspace(0, n_all - 1, min(n_all, param('MAX_FRAMES', 150, int))).round().astype(int))
    frames, labels = frames[keep], [labels[i] for i in keep]

    quantity, si = param('QUANTITY'), param('SI_UNIT')
    # the file's own units attribute, when the step does not say (gridMET and ERA5 temperatures are in K)
    if quantity and not si and var_units:
        attr = str(var_units).strip()
        known = {'K': 'K', 'kelvin': 'K', 'degK': 'K', 'degC': '°C', 'celsius': '°C', 'C': '°C', '°C': '°C',
                 'm': 'm', 'cm': 'cm', 'mm': 'mm', 'km': 'km', 'm s-1': 'm/s', 'm/s': 'm/s', 'm3 s-1': 'm³/s', 'm3/s': 'm³/s'}
        si = known.get(attr) or known.get(attr.lower())
        if si == units.QUANTITIES[quantity][0]:
            si = None
    if quantity and quantity not in units.QUANTITIES:
        fail(f'quantity must be one of {sorted(units.QUANTITIES)}')
    name = param('NAME') or (variable.replace('_', ' ').capitalize() if variable else 'Value')
    mask_below = param('MASK_BELOW', None, float)
    if mask_below is not None:
        frames = np.where(frames <= mask_below, np.nan, frames)

    if mode == 'classes':
        vals = np.unique(frames[np.isfinite(frames)]).astype(int)
        if len(vals) > 30:
            fail(f'{len(vals)} distinct values: classes mode is for categorical rasters (at most 30 classes)')
        is_nlcd = set(vals) <= set(NLCD)
        names = P.get('class_names') or {}
        if isinstance(names, str):
            names = json.loads(names)
        cols = [NLCD[v][1] if is_nlcd else plt.get_cmap('tab20')(i % 20) for i, v in enumerate(vals)]
        cname = {v: (NLCD[v][0] if is_nlcd else names.get(str(v), f'Class {v}')) for v in vals}
        cmap = ListedColormap(cols)
        bounds = np.concatenate([vals - 0.5, [vals[-1] + 0.5]])
        norm = BoundaryNorm(bounds, cmap.N)
        shown, unit_text, vmin, vmax = frames, None, None, None
    else:
        shown = frames - frames[0] if mode == 'change' else frames
        if quantity:
            shown = np.asarray(units.show(shown, quantity, si=si) if mode == 'values' or units.QUANTITIES[quantity][2] is not None
                               else shown * 9 / 5 if units.system() == 'us' else shown)
            unit_text = units.unit(quantity)
            if mode == 'change' and quantity == 'temperature' and units.system() == 'us':
                unit_text = '°F'
        else:
            unit_text = var_units
        finite = shown[np.isfinite(shown)]
        if finite.size == 0:
            fail('no values left to draw after mask_below')
        if mode == 'change':
            lim = float(np.percentile(np.abs(finite), 98)) or float(np.abs(finite).max()) or 1.0
            vmin, vmax = -lim, lim
            cmap = plt.get_cmap(param('CMAP', 'RdBu'))
        else:
            vmin, vmax = float(np.percentile(finite, 2)), float(np.percentile(finite, 98))
            if 0 <= finite.min() <= 0.1 * vmax:  # magnitudes such as depth or rain start at zero
                vmin = 0.0
            if vmax <= vmin:
                vmin, vmax = float(finite.min()), float(finite.max()) + 1e-9
            cmap = plt.get_cmap(param('CMAP', 'Blues' if quantity in ('water_depth', 'depth') else 'viridis'))
        vmin = param('VMIN', vmin, float)
        vmax = param('VMAX', vmax, float)
        norm = None

    crs = CRS.from_user_input(crs) if crs is not None else None
    h, w = frames.shape[1:]
    geographic = crs is not None and crs.is_geographic
    k = 1 if geographic else 1000.0
    extent = [tr.c / k, (tr.c + tr.a * w) / k, (tr.f + tr.e * h) / k, tr.f / k]
    xlabel, ylabel = ('Longitude (°E)', 'Latitude (°N)') if geographic else ('Easting (km)', 'Northing (km)')

    shade = None
    base = param('BASEMAP')
    if base:
        from rasterio.warp import Resampling, reproject
        if not Path(base).exists():
            fail(f'basemap not found: {base}')
        dem = np.full((h, w), np.nan)
        with rasterio.open(base) as d:
            reproject(rasterio.band(d, 1), dem, dst_transform=tr, dst_crs=crs, dst_nodata=np.nan, resampling=Resampling.bilinear)
        if np.isfinite(dem).any():
            cell = abs(tr.a) * (111320 * np.cos(np.radians(tr.f)) if geographic else 1)
            shade = LightSource(azdeg=315, altdeg=45).hillshade(np.nan_to_num(dem, nan=np.nanmin(dem)), vert_exag=2, dx=cell, dy=cell)
            shade = np.ma.masked_where(~np.isfinite(dem), shade)

    # Per-frame statistics in the displayed units (classes: share of each class).
    import pandas as pd
    cell_km2 = None if geographic else abs(tr.a * tr.e) / 1e6
    rows = []
    for lab, f in zip(labels, shown):
        ok = np.isfinite(f)
        if mode == 'classes':
            tot = ok.sum()
            for v in vals:
                rows.append({'frame': lab, 'class': int(v), 'name': cname[v], 'fraction': float((f[ok] == v).sum() / tot) if tot else np.nan})
        else:
            r = {'frame': lab, 'cells_drawn': int(ok.sum()), 'mean': float(np.nanmean(f)) if ok.any() else np.nan,
                 'min': float(np.nanmin(f)) if ok.any() else np.nan, 'max': float(np.nanmax(f)) if ok.any() else np.nan}
            if cell_km2 is not None and mask_below is not None:
                r['area_drawn_' + ('mi2' if units.system() == 'us' else 'km2')] = float(units.show(ok.sum() * cell_km2, 'area'))
            rows.append(r)
    outdir = Path(param('OUTPUT_DIR', os.environ.get('HYDROCLAW_OUTPUT_DIR') or 'Analysis/outputs/animation'))
    outdir.mkdir(parents=True, exist_ok=True)
    stats = pd.DataFrame(rows)
    if unit_text and mode != 'classes':
        stats = stats.rename(columns={c: f'{c}_{unit_text}' for c in ('mean', 'min', 'max')})
    stats.to_csv(outdir / 'frames.csv', index=False)

    cbar_label = (f'Change in {name.lower()}' if mode == 'change' else name) + (f' ({unit_text})' if unit_text else '')
    aspect = h / w
    fw = 7.0
    fh = min(9.0, max(3.5, fw * aspect * (0.82 if mode != 'classes' else 0.62) + 1.2))

    def draw_on(ax, f):
        if shade is not None:
            ax.imshow(shade, cmap='gray', extent=extent, vmin=0, vmax=1, interpolation='nearest')
        return ax.imshow(np.ma.masked_invalid(f), cmap=cmap, norm=norm, vmin=None if norm else vmin, vmax=None if norm else vmax,
                         extent=extent, interpolation='nearest')

    def legend_or_bar(fig, ax, im):
        if mode == 'classes':
            ax.legend([Patch(facecolor=c, edgecolor='none') for c in cols], [cname[v] for v in vals],
                      loc='upper left', bbox_to_anchor=(1.02, 1), fontsize=8, frameon=False)
        else:
            fig.colorbar(im, ax=ax, label=cbar_label, shrink=0.85)

    def label_axes(ax):
        ax.set_xlabel(xlabel)
        ax.set_ylabel(ylabel)

    files = {}
    # Key frames: a static panel for print, up to four frames evenly spaced among those with data.
    has = [i for i in range(len(shown)) if np.isfinite(shown[i]).any()] or list(range(len(shown)))
    picks = [has[j] for j in np.unique(np.linspace(0, len(has) - 1, min(4, len(has))).round().astype(int))]
    nc = 2 if len(picks) == 4 else len(picks)
    nr = int(np.ceil(len(picks) / nc))
    pw = 3.6
    extra = 0.45 * np.ceil(len(vals) / 3) if mode == 'classes' else 0
    fig, axes = plt.subplots(nr, nc, figsize=(pw * nc + (0 if mode == 'classes' else 1.1), (pw * aspect + 0.8) * nr + extra),
                             squeeze=False, layout='constrained')
    for ax, i in zip(axes.flat, picks):
        im = draw_on(ax, shown[i])
        ax.set_title(labels[i], fontsize=10)
        ax.set_xlabel(xlabel, fontsize=9)
        ax.set_ylabel(ylabel, fontsize=9)
        ax.tick_params(labelsize=8)
        ax.xaxis.set_major_locator(plt.MaxNLocator(4))
        ax.yaxis.set_major_locator(plt.MaxNLocator(4))
    for ax in list(axes.flat)[len(picks):]:
        ax.set_visible(False)
    if mode == 'classes':
        fig.legend([Patch(facecolor=c, edgecolor='none') for c in cols], [cname[v] for v in vals], loc='outside lower center',
                   ncol=3, fontsize=8, frameon=False)
    else:
        fig.colorbar(im, ax=axes, label=cbar_label, shrink=0.8)
    fig.savefig(outdir / 'key_frames.png', dpi=200)
    plt.close(fig)
    files['key_frames.png'] = str(outdir / 'key_frames.png')

    fig, ax = plt.subplots(figsize=(fw + (2.2 if mode == 'classes' else 0), fh))
    im = draw_on(ax, shown[0])
    legend_or_bar(fig, ax, im)
    label_axes(ax)
    head = ax.set_title('')

    def frame(i):
        im.set_data(np.ma.masked_invalid(shown[i]))
        head.set_text(labels[i])
        return im, head

    fig.tight_layout()
    fps = param('FPS', 6, float)
    # Each frame is drawn once into the canvas buffer; the GIF and the MP4 are written from the same pixels.
    from PIL import Image
    fig.set_dpi(100)
    pics = []
    for i in range(len(shown)):
        frame(i)
        fig.canvas.draw()
        pics.append(np.asarray(fig.canvas.buffer_rgba())[..., :3].copy())
    plt.close(fig)
    gif = outdir / 'animation.gif'
    imgs = [Image.fromarray(a) for a in pics]
    imgs[0].save(gif, save_all=True, append_images=imgs[1:], duration=int(round(1000 / fps)), loop=0)
    files['animation.gif'] = str(gif)
    if FFMpegWriter.isAvailable():
        import subprocess
        ph, pw_ = pics[0].shape[:2]
        mp4 = outdir / 'animation.mp4'
        cmd = [plt.rcParams['animation.ffmpeg_path'], '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
               '-s', f'{pw_}x{ph}', '-r', str(fps), '-i', '-', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2',
               '-vcodec', 'libx264', '-pix_fmt', 'yuv420p', str(mp4)]
        run = subprocess.run(cmd, input=b''.join(a.tobytes() for a in pics), capture_output=True)
        if run.returncode == 0:
            files['animation.mp4'] = str(mp4)
    files['frames.csv'] = str(outdir / 'frames.csv')

    complete({'figure': files['animation.gif'], 'output_file': files['animation.gif'], 'files': files,
              'frames': len(shown), 'frames_in_input': n_all, 'first': labels[0], 'last': labels[-1],
              'mode': mode, 'grid': f'{w} x {h} cells', 'crs': str(crs) if crs else None,
              'color_limits': None if mode == 'classes' else [vmin, vmax], 'units': unit_text,
              'classes': {int(v): cname[v] for v in vals} if mode == 'classes' else None,
              'masked_at_or_below': mask_below, 'basemap': base,
              'note': 'Frames are times in the data; nothing is interpolated between them. One colour scale for all frames.'})


if __name__ == '__main__':
    try:
        main()
    except hydroclaw._Done:
        pass
