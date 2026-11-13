"""
Interactive and reproducible companions for saved figures.

Every matplotlib figure a HydroClaw step saves (Figure.savefig, wrapped in hydroclaw.py) also
gets <name>.figure.json beside it: the data each axes draws (lines, points, bars, shaded bands,
raster grids with their colour scale), the axis labels and limits, and the step that made it
(skill and parameters). The app opens that file in an interactive viewer (zoom, hover, series,
colour range); the parameters let the step be run again with changed settings, which writes a
new static figure for the manuscript.

Nothing here alters the figure. Any failure is reported on stderr and the save goes on.
"""
import base64
import json
import os
import re
import sys
from pathlib import Path

import numpy as np

MAX_POINTS = 5000      # per line or point set
MAX_CELLS = 300        # raster cells on the long side
ALT_CMAPS = ('viridis', 'cividis', 'Blues', 'YlGnBu', 'magma', 'RdBu_r', 'BrBG')


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if not np.isfinite(f) else float(f'{f:.6g}')


def _arr(a):
    a = np.asarray(a, dtype=float)
    return [None if not np.isfinite(x) else float(f'{x:.6g}') for x in a]


def _thin(n):
    return slice(None, None, max(1, int(np.ceil(n / MAX_POINTS))))


def _is_date_axis(axis):
    fmt = type(axis.get_major_formatter()).__name__
    return 'Date' in fmt or 'Concise' in fmt


def _dates(vals):
    import matplotlib.dates as mdates
    out = []
    for v in vals:
        try:
            out.append(None if not np.isfinite(v) else mdates.num2date(v).strftime('%Y-%m-%dT%H:%M:%SZ'))
        except Exception:
            out.append(None)
    return out


def _color(c):
    from matplotlib.colors import to_hex
    try:
        return to_hex(c, keep_alpha=False)
    except Exception:
        return None


def _lut(cmap, n=256):
    from matplotlib.colors import to_hex
    return [to_hex(cmap(i / (n - 1))) for i in range(n)]


def _minmax(n):
    """Indices that keep each bucket's lowest and highest value, in order (peaks survive)."""
    return None if n <= MAX_POINTS else np.array_split(np.arange(n), MAX_POINTS // 2)


def _xy(ax, xy, keep_extremes=False):
    xy = np.asarray(xy, dtype=float)
    if xy.ndim != 2 or xy.shape[1] != 2 or not len(xy):
        return None, None
    buckets = _minmax(len(xy)) if keep_extremes else None
    if buckets is not None:
        y = xy[:, 1]
        idx = []
        for b in buckets:
            yb = y[b]
            if np.isfinite(yb).any():
                lo, hi = b[np.nanargmin(yb)], b[np.nanargmax(yb)]
                idx.extend(sorted({lo, hi}))
            else:
                idx.append(b[0])   # keep the gap
        xy = xy[idx]
    else:
        xy = xy[_thin(len(xy))]
    x = _dates(xy[:, 0]) if _is_date_axis(ax.xaxis) else _arr(xy[:, 0])
    y = _dates(xy[:, 1]) if _is_date_axis(ax.yaxis) else _arr(xy[:, 1])
    return x, y


def _label(artist):
    lab = artist.get_label()
    return None if not lab or lab.startswith('_') else lab


def _image(im, extent=None, origin=None):
    from matplotlib.colors import BoundaryNorm, LogNorm
    a = np.ma.masked_invalid(np.ma.asarray(im.get_array(), dtype=float))
    if a.ndim != 2:
        return None   # RGB images (photos, basemaps already composited) are not data
    h, w = a.shape
    step = max(1, int(np.ceil(max(h, w) / MAX_CELLS)))
    a = a[::step, ::step]
    vals = a.filled(np.nan)
    lo, hi = im.get_clim()
    finite = vals[np.isfinite(vals)]
    dmin = float(finite.min()) if finite.size else 0.0
    dmax = float(finite.max()) if finite.size else 1.0
    span = (dmax - dmin) or 1.0
    q = np.where(np.isfinite(vals), np.round((vals - dmin) / span * 65534), 65535).astype('<u2')
    ext = extent if extent is not None else im.get_extent()
    out = {
        'shape': list(vals.shape), 'origin': origin or getattr(im, 'origin', 'upper'), 'extent': [_num(e) for e in ext],
        'encoding': 'uint16-linear', 'data_min': dmin, 'data_max': dmax,
        'values': base64.b64encode(q.tobytes()).decode('ascii'),
        'integer': bool(finite.size and np.allclose(finite, np.round(finite))),
        'vmin': _num(lo), 'vmax': _num(hi), 'cmap': im.get_cmap().name,
        'scale': 'log' if isinstance(im.norm, LogNorm) else 'linear',
        'downsampled_by': step, 'alpha': _num(im.get_alpha()) if im.get_alpha() is not None else None,
    }
    if isinstance(im.norm, BoundaryNorm):
        b = list(im.norm.boundaries)
        cm = im.get_cmap()
        out['classes'] = [{'from': _num(b[i]), 'to': _num(b[i + 1]), 'color': _color(cm(i / max(1, len(b) - 2)))} for i in range(len(b) - 1)]
    else:
        out['lut'] = _lut(im.get_cmap())
        import matplotlib
        out['alt_luts'] = {n: _lut(matplotlib.colormaps[n]) for n in ALT_CMAPS if n in matplotlib.colormaps and n != im.get_cmap().name}
    cb = getattr(im, 'colorbar', None)
    if cb is not None:
        out['label'] = cb.ax.get_ylabel() or cb.ax.get_xlabel() or None
    return out


def _geo(ax):
    """For a map panel, a function (artist transform, xy) -> longitude/latitude; None otherwise.

    Cartopy axes: artists drawn in the axes' projection are converted to longitude/latitude;
    artists drawn with transform=<a longitude/latitude CRS> already hold longitude/latitude.
    Plain axes count as a map when their labels name longitude and latitude and their limits fit.
    """
    proj = getattr(ax, 'projection', None)
    if proj is not None and type(ax).__name__ == 'GeoAxes':
        try:
            import cartopy.crs as ccrs
        except Exception:
            return None
        pc = ccrs.PlateCarree()

        def to_ll(tr, xy):
            xy = np.asarray(xy, dtype=float).reshape(-1, 2)
            if tr is not None and tr != ax.transData:
                return xy
            return pc.transform_points(proj, xy[:, 0], xy[:, 1])[:, :2]
        return to_ll
    xl, yl = ax.get_xlim(), ax.get_ylim()
    if (re.search('lon', ax.get_xlabel() or '', re.I) and re.search('lat', ax.get_ylabel() or '', re.I)
            and max(abs(v) for v in xl) <= 180 and max(abs(v) for v in yl) <= 90):
        return lambda tr, xy: np.asarray(xy, dtype=float).reshape(-1, 2)
    return None


def _axes(ax):
    from matplotlib.collections import LineCollection, PatchCollection, PathCollection, PolyCollection
    from matplotlib.container import BarContainer
    from matplotlib.image import AxesImage
    from matplotlib.patches import Rectangle
    d = {'title': ax.get_title() or None, 'xlabel': ax.get_xlabel() or None, 'ylabel': ax.get_ylabel() or None,
         'xscale': ax.get_xscale(), 'yscale': ax.get_yscale(),
         'xdate': _is_date_axis(ax.xaxis), 'ydate': _is_date_axis(ax.yaxis),
         'xlim': _dates(ax.get_xlim()) if _is_date_axis(ax.xaxis) else [_num(v) for v in ax.get_xlim()],
         'ylim': _dates(ax.get_ylim()) if _is_date_axis(ax.yaxis) else [_num(v) for v in ax.get_ylim()],
         'aspect': 'equal' if ax.get_aspect() in ('equal', 1.0) else 'auto',
         'lines': [], 'points': [], 'bars': [], 'bands': [], 'images': []}
    geo = _geo(ax)
    if geo:
        x0, x1 = ax.get_xlim()
        y0, y1 = ax.get_ylim()
        ll = geo(ax.transData, [[x0, y0], [x1, y0], [x0, y1], [x1, y1]])
        d.update({'geo': True, 'shapes': [],
                  'bounds': [_num(np.nanmin(ll[:, 0])), _num(np.nanmin(ll[:, 1])), _num(np.nanmax(ll[:, 0])), _num(np.nanmax(ll[:, 1]))]})
    for ln in ax.get_lines():
        xy = np.array(ln.get_xydata(), dtype=float)
        # axhline/axvline (thresholds, dates of events) are drawn in axes fractions on one axis
        try:
            x_data, y_data = ln.get_transform().contains_branch_seperately(ax.transData)
        except Exception:
            x_data = y_data = True
        if len(xy) and not x_data:
            xy[:, 0] = np.interp(xy[:, 0], [0, 1], ax.get_xlim())
        if len(xy) and not y_data:
            xy[:, 1] = np.interp(xy[:, 1], [0, 1], ax.get_ylim())
        if geo:
            xy = geo(ln.get_transform(), xy)
        x, y = _xy(ax, xy, keep_extremes=not geo)
        if x is None:
            continue
        d['lines'].append({'label': _label(ln), 'color': _color(ln.get_color()), 'width': _num(ln.get_linewidth()),
                           'style': ln.get_linestyle(), 'marker': None if ln.get_marker() in (None, 'None', '') else str(ln.get_marker()),
                           'x': x, 'y': y})
    for c in ax.collections:
        if isinstance(c, PathCollection):
            x, y = _xy(ax, geo(c.get_offset_transform(), c.get_offsets()) if geo else c.get_offsets())
            if x is None:
                continue
            fc = c.get_facecolors()
            arr = c.get_array()
            d['points'].append({'label': _label(c), 'color': _color(fc[0]) if len(fc) else None, 'x': x, 'y': y,
                                **({'value': _arr(np.asarray(arr, float)[_thin(len(arr))])} if arr is not None and len(arr) == len(c.get_offsets()) else {})})
        elif type(c).__name__ == 'QuadMesh':
            coords = np.asarray(c.get_coordinates(), dtype=float)
            ext = (float(np.nanmin(coords[..., 0])), float(np.nanmax(coords[..., 0])), float(np.nanmin(coords[..., 1])), float(np.nanmax(coords[..., 1])))
            flip = coords[0, 0, 1] > coords[-1, 0, 1]
            got = _image(c, extent=ext, origin='upper' if flip else 'lower')
            if got:
                d['images'].append(got)
        elif geo and isinstance(c, (PolyCollection, PatchCollection, LineCollection)):
            # outlines and lines on a map (basins, rivers, gauges' catchments drawn by geopandas)
            fc, ec = c.get_facecolor(), c.get_edgecolor()
            filled = len(fc) and fc[0][3] > 0
            for path in c.get_paths()[:300]:
                for ring in path.to_polygons(closed_only=False)[:20]:
                    x, y = _xy(ax, geo(c.get_transform(), ring))
                    if x is not None:
                        d['shapes'].append({'label': _label(c), 'line': _color(ec[0]) if len(ec) else None,
                                            'fill': _color(fc[0]) if filled else None, 'x': x, 'y': y})
        elif isinstance(c, PolyCollection):
            for path in c.get_paths()[:20]:
                x, y = _xy(ax, path.vertices)
                if x is not None:
                    fc = c.get_facecolor()
                    d['bands'].append({'label': _label(c), 'color': _color(fc[0]) if len(fc) else None, 'x': x, 'y': y})
    for cont in ax.containers:
        if isinstance(cont, BarContainer):
            rects = [p for p in cont.patches if isinstance(p, Rectangle)]
            horiz = getattr(cont, 'orientation', 'vertical') == 'horizontal'
            d['bars'].append({'label': _label(cont), 'orientation': 'horizontal' if horiz else 'vertical',
                              'color': _color(rects[0].get_facecolor()) if rects else None,
                              'x': _arr([r.get_x() for r in rects]), 'width': _arr([r.get_width() for r in rects]),
                              'y': _arr([r.get_y() for r in rects]), 'height': _arr([r.get_height() for r in rects])})
    for im in ax.get_images():
        if isinstance(im, AxesImage):
            got = _image(im)
            if got:
                d['images'].append(got)
    if geo:
        for got in d['images']:
            # raster corners in longitude/latitude, so the viewer can lay it on a basemap
            e0, e1, f0, f1 = got['extent']
            ll = geo(ax.transData, [[e0, f0], [e1, f0], [e0, f1], [e1, f1]])
            got['extent'] = [_num(np.nanmin(ll[:, 0])), _num(np.nanmax(ll[:, 0])), _num(np.nanmin(ll[:, 1])), _num(np.nanmax(ll[:, 1]))]
    return d


def _source():
    """The step that made the figure, as the app needs it to run the step again."""
    try:
        payload = json.loads(os.environ.get('SKILL_PAYLOAD') or '{}')
    except ValueError:
        payload = {}
    script_file = os.environ.get('HYDROCLAW_SCRIPT_FILE')
    if 'script' in payload and script_file:
        payload = {**{k: v for k, v in payload.items() if k != 'script'}, 'script_file': script_file.replace('\\', '/')}
    return {'skill': os.environ.get('HYDROCLAW_SKILL_ID') or None, 'params': payload,
            'project': os.environ.get('SKILL_PROJECT') or None}


def export(fig, fname):
    if not isinstance(fname, (str, os.PathLike)):
        return None
    try:
        p = Path(fname)
        axes = [ax for ax in fig.axes if ax.get_label() != '<colorbar>' and ax.get_visible()]
        doc = {'version': 1, 'static': p.name, 'size_in': [_num(v) for v in fig.get_size_inches()],
               'suptitle': fig._suptitle.get_text() if getattr(fig, '_suptitle', None) else None,
               'axes': [_axes(ax) for ax in axes], 'source': _source()}
        target = p.with_name(p.stem + '.figure.json')
        target.write_text(json.dumps(doc, separators=(',', ':')), encoding='utf-8')
        return target
    except Exception as e:   # the figure itself is saved; the companion is a convenience
        print(f'[hydroclaw] figure data not written for {fname}: {e}', file=sys.stderr)
        return None
