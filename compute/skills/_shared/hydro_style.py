"""
compute/skills/_shared/hydro_style.py
─────────────────────────────────────
HydroClaw's publication figure style, used by every figure-producing skill
and available to method scripts run by hydro-run-python
(`from hydro_style import ...`).

It follows the figures4papers conventions (Chen Liu, github.com/ChenLiu-1996/
figures4papers, CC BY-NC 4.0) as curated for hydrology in HydroSuiteAnalysis
(scripts/pipeline/fig_style.py): Helvetica/Arial sans-serif, no top/right
spines, frameless legends, minimal or no grid, white background, tight layout
with pad 2, 300 dpi (editable SVG text), and the blue / red / green / neutral
semantic palette.

Semantics (keep them consistent across figures in a paper):
  reference dataset   → blue_main   (e.g. AORC)
  evaluated dataset   → red_strong  (e.g. NLDAS-3)
  observations        → neutral_dark (e.g. GHCN stations)
  improvements        → greens; contrasts/thresholds → reds; background → neutral

Usage:
    from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, DEFAULT_COLORS
    apply_publication_style()                      # once, before creating figures
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.plot(x, y_ref, color=ROLE_COLORS['reference'], label='AORC')
    finalize_figure(fig, 'Figures/precip_climatology.png', formats=['png', 'pdf'])
"""
from pathlib import Path

import sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

# ── Palette (figures4papers canonical colors) ────────────────────────────────
class _Palette(dict):
    """Named colours; PALETTE[i] also gives the i-th, for scripts that treat it as a list."""
    def __getitem__(self, key):
        if isinstance(key, int):
            return list(self.values())[key]
        if key not in self:
            # name the colours there are, so a script is fixed in one try
            raise KeyError(f"PALETTE has no colour '{key}'; its colours are: {', '.join(self.keys())}")
        return super().__getitem__(key)


PALETTE = _Palette({
    'blue_main':      '#0F4D92',
    'blue_secondary': '#3775BA',
    'green_1':        '#DDF3DE',
    'green_2':        '#AADCA9',
    'green_3':        '#8BCF8B',
    'red_1':          '#F6CFCB',
    'red_2':          '#E9A6A1',
    'red_strong':     '#B64342',
    'neutral':        '#CFCECE',
    'neutral_mid':    '#767676',
    'neutral_dark':   '#4D4D4D',
    'highlight':      '#FFD700',
    'teal':           '#42949E',
    'violet':         '#9A4D8E',
    'tan':            '#DAA87C',
})

# Dataset roles from the study spec (set_scope datasets[].role).
ROLE_COLORS = {
    'reference':   PALETTE['blue_main'],
    'evaluated':   PALETTE['red_strong'],
    'observation': PALETTE['neutral_dark'],
    'input':       PALETTE['teal'],
}

# Series order when no role applies: never cycled past its length; fold
# extra series into "other" or small multiples instead.
DEFAULT_COLORS = [PALETTE['blue_main'], PALETTE['red_strong'], PALETTE['green_3'],
                  PALETTE['teal'], PALETTE['violet'], PALETTE['tan'], PALETTE['neutral_dark']]

SEASON_COLORS = {
    'DJF': PALETTE['blue_secondary'],
    'MAM': PALETTE['green_3'],
    'JJA': PALETTE['teal'],
    'SON': PALETTE['violet'],
}

VAR_COLORS = {
    'precip': PALETTE['blue_main'], 'temp': PALETTE['red_strong'], 'shortwave': PALETTE['green_3'],
    'longwave': PALETTE['teal'], 'specific_humidity': PALETTE['violet'], 'wind_2m': PALETTE['tan'],
    'pressure': PALETTE['neutral_dark'], 'surface_pressure': PALETTE['neutral_dark'], 'et0': PALETTE['blue_secondary'],
    'flow': PALETTE['blue_main'], 'baseflow': PALETTE['teal'], 'pet': PALETTE['tan'],
}

VAR_LABELS = {
    'precip': 'Precipitation', 'temp': 'Temperature', 'shortwave': 'Shortwave', 'longwave': 'Longwave',
    'specific_humidity': 'Sp. Humidity', 'wind_2m': '2-m Wind', 'pressure': 'Pressure',
    'surface_pressure': 'Pressure', 'et0': r'ET$_0$', 'flow': 'Streamflow', 'baseflow': 'Baseflow', 'pet': 'PET',
}

# Reference lines (thresholds, design levels) and drought/wet classes.
THRESHOLD_COLOR = PALETTE['red_strong']
DROUGHT_CLASS_COLORS = {
    'extremely dry': PALETTE['red_strong'], 'severely dry': PALETTE['red_2'], 'moderately dry': PALETTE['red_1'],
    'near normal': PALETTE['neutral'],
    'moderately wet': PALETTE['green_1'], 'very wet': PALETTE['green_2'], 'extremely wet': PALETTE['green_3'],
}

BAR_KW = dict(edgecolor='black', linewidth=1.5, alpha=0.88)
BAR_WIDTH = 0.32


def apply_publication_style(font_size: int = 16, axes_linewidth: float = 2.5, use_tex: bool = False):
    """Set rcParams once before creating figures. font_size 24 / linewidth 3
    for large comparison bars, 16 / 2.5 standard, 14 / 2 for compact panels."""
    plt.rcParams.update({
        'font.family': 'sans-serif',
        'font.sans-serif': ['Helvetica', 'Arial', 'DejaVu Sans', 'sans-serif'],
        'font.size': font_size,
        'axes.spines.top': False,
        'axes.spines.right': False,
        'axes.linewidth': axes_linewidth,
        'axes.labelsize': font_size,
        'axes.titlesize': font_size,
        'axes.grid': False,
        'xtick.labelsize': font_size - 2,
        'ytick.labelsize': font_size - 2,
        'legend.frameon': False,
        'legend.fontsize': font_size - 2,
        'lines.linewidth': 2.5,
        'svg.fonttype': 'none',
        'pdf.fonttype': 42,
        'figure.dpi': 100,
        'savefig.dpi': 300,
        'figure.facecolor': 'white',
    })
    if use_tex:
        plt.rcParams['text.usetex'] = True


def map_gridlines(ax, left=True, bottom=True, n=3, **kw):
    """Degree gridlines on a cartopy map, labelled on the left and bottom only (pass left=False or
    bottom=False for inner panels of a grid), with at most n labelled lines kept away from the
    panel edges, where they would run into the next panel's labels. The degree labels (77.70°W,
    39.04°N) name the axes, so a map needs no set_xlabel/set_ylabel."""
    from matplotlib.ticker import FixedLocator, MaxNLocator
    import cartopy.crs as ccrs
    x0, x1, y0, y1 = ax.get_extent(crs=ccrs.PlateCarree())
    def inside(a, b):
        w = b - a
        ticks = [t for t in MaxNLocator(n + 2).tick_values(a, b) if a + 0.12 * w <= t <= b - 0.12 * w]
        return ticks[:n] if len(ticks) > n else ticks
    gl = ax.gridlines(crs=ccrs.PlateCarree(), draw_labels=True, linewidth=0.3, alpha=0.4, **kw)
    gl.top_labels = gl.right_labels = False
    gl.left_labels, gl.bottom_labels = left, bottom
    gl.xlocator, gl.ylocator = FixedLocator(inside(x0, x1)), FixedLocator(inside(y0, y1))
    return gl


def finalize_figure(fig, out_path, formats=None, dpi: int = 300, pad: float = 2.0, close: bool = True,
                    bbox_inches=None, **kwargs):
    """tight_layout(pad), save at 300 dpi on white, close. formats=['png','pdf'] writes
    each next to out_path. Returns the list of written paths (first = out_path's format)."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        fig.tight_layout(pad=pad)
    except Exception:
        pass  # polar/gridspec layouts may not support tight_layout
    save_kw = dict(dpi=dpi, facecolor='white', edgecolor='none')
    if bbox_inches:
        save_kw['bbox_inches'] = bbox_inches
    save_kw.update(kwargs)
    exts = [out_path.suffix.lstrip('.') or 'png'] + [f for f in (formats or []) if f != (out_path.suffix.lstrip('.') or 'png')]
    written = []
    for ext in exts:
        p = out_path.with_suffix(f'.{ext}')
        fig.savefig(str(p), **save_kw)
        written.append(str(p))
    # data and source beside the image, for the interactive viewer and re-runs (skills that
    # import hydroclaw.py get this from its savefig wrapper already)
    if not getattr(type(fig).savefig, '_hc_checked', False):
        try:
            import figure_data
            figure_data.export(fig, out_path)
        except Exception as e:
            print(f'[hydro_style] figure data not written: {e}', file=sys.stderr)
    if close:
        plt.close(fig)
    return written


def annotate_bars(ax, bars, fmt='{:.2f}', fontsize=11, padding=3, color='black', bold=False):
    """Value text above each bar in a BarContainer."""
    for bar in bars:
        h = bar.get_height()
        if np.isfinite(h):
            ax.text(bar.get_x() + bar.get_width() / 2.0, h + padding, fmt.format(h), ha='center', va='bottom',
                    fontsize=fontsize, color=color, fontweight='bold' if bold else 'normal')


def make_legend_panel(ax, handles, labels, fontsize=18, loc='center', ncols=1, **kwargs):
    """Turn ax into a legend-only panel, keeping data panels clear."""
    ax.set_axis_off()
    ax.legend(handles, labels, loc=loc, fontsize=fontsize, frameon=False, ncol=ncols, **kwargs)


def style_ticks(ax, length=6, width=1.5, labelsize=None):
    kw = dict(length=length, width=width, direction='out')
    if labelsize is not None:
        kw['labelsize'] = labelsize
    ax.tick_params(**kw)


def vlab(var: str) -> str:
    return VAR_LABELS.get(var, var.replace('_', ' ').title())


def color_for(name: str, role: str = None, index: int = 0) -> str:
    """Color for a series: its dataset role, else a known variable, else the default order."""
    if role in ROLE_COLORS:
        return ROLE_COLORS[role]
    if name in VAR_COLORS:
        return VAR_COLORS[name]
    return DEFAULT_COLORS[index % len(DEFAULT_COLORS)]


# The study's display units (SI or US customary) and the figure rules checked on save.
from units import show, label, unit, to_si  # noqa: E402,F401
from figure_checks import allow_zoom  # noqa: E402,F401

# Names used by earlier skills.
apply_style = apply_publication_style
CATEGORICAL = DEFAULT_COLORS
SEVERITY = {'emergency': PALETTE['red_strong'], 'warning': PALETTE['red_2'], 'moderate': PALETTE['red_1'],
            'watch': PALETTE['highlight'], 'none': PALETTE['green_3']}
UNIT_SUFFIX = [('_mm_day', 'mm d⁻¹'), ('_mm_d', 'mm d⁻¹'), ('_m3s', 'm³ s⁻¹'), ('_m3_s', 'm³ s⁻¹'), ('_cms', 'm³ s⁻¹'),
               ('_cfs', 'ft³ s⁻¹'), ('_mm', 'mm'), ('_cm', 'cm'), ('_ft', 'ft'), ('_m', 'm'), ('_km2', 'km²'), ('_mi2', 'mi²'),
               ('_days', 'days'), ('_doy', 'day of year'), ('_degc', '°C'), ('_pct', '%'), ('_percent', '%')]


def column_label(name, label=None):
    """Axis label from a column name whose suffix gives the unit ('peak_swe_mm' -> 'peak swe (mm)').
    A label the caller passes wins; a name without a known unit suffix comes back as words."""
    if label:
        return label
    n = str(name)
    for suf, u in UNIT_SUFFIX:
        if n.lower().endswith(suf) and len(n) > len(suf):
            return f"{n[:-len(suf)].replace('_', ' ')} ({u})"
    return n.replace('_', ' ')


def dress_map(ax, left=True, bottom=True, n=3, scale_bar=True, north_arrow=True, legend='right', legend_kw=None, **grid_kw):
    """Dress a cartopy GeoAxes as a map: labelled longitude/latitude gridlines (map_gridlines), a
    scale bar (lower left, geodesic length at the map centre) and a north arrow (upper right,
    pointing to true north at the centre) on regional maps (under 30 degrees across; on larger maps
    both mislead and are left out), and the legend outside the map (legend='right' or 'below';
    None leaves the legend to the caller). Nothing is fetched: no web tiles. Call it after
    set_extent and after drawing the labelled artists. Returns the gridliner."""
    import math
    import numpy as np
    import cartopy.crs as ccrs
    from cartopy.geodesic import Geodesic
    from matplotlib.font_manager import FontProperties
    from mpl_toolkits.axes_grid1.anchored_artists import AnchoredSizeBar
    # labels on the frame only: inline labels on conic projections repeat the longitudes inside the map
    grid_kw.setdefault('x_inline', False)
    grid_kw.setdefault('y_inline', False)
    grid_kw.setdefault('rotate_labels', False)
    gl = map_gridlines(ax, left=left, bottom=bottom, n=n, **grid_kw)
    pc = ccrs.PlateCarree()
    x0, x1, y0, y1 = ax.get_extent(crs=pc)
    lon, lat = (x0 + x1) / 2, (y0 + y1) / 2
    regional = (x1 - x0) < 30 and (y1 - y0) < 30
    xl, yl = ax.get_xlim(), ax.get_ylim()
    if scale_bar and regional:
        geod = Geodesic()
        width_km = float(np.asarray(geod.inverse((x0, lat), (x1, lat)))[0, 0]) / 1000
        target = width_km / 5
        mag = 10 ** math.floor(math.log10(target))
        km = max(k * mag for k in (1, 2, 5) if k * mag <= target)
        end = np.asarray(geod.direct((lon, lat), 90, km * 1000))[0]
        a = ax.projection.transform_points(pc, np.array([lon, end[0]]), np.array([lat, end[1]]))
        size = float(math.hypot(a[1, 0] - a[0, 0], a[1, 1] - a[0, 1]))
        bar = AnchoredSizeBar(ax.transData, size, f'{km:g} km', 'lower left', pad=0.4, borderpad=0.6, sep=3, color='black',
                              frameon=True, size_vertical=0.008 * abs(yl[1] - yl[0]), fontproperties=FontProperties(size=9))
        bar.patch.set(alpha=0.75, edgecolor='none')
        ax.add_artist(bar)
    if north_arrow and regional:
        a = ax.projection.transform_points(pc, np.array([lon, lon]), np.array([lat, lat + 0.05 * (y1 - y0)]))
        dx, dy = np.diff(ax.transData.transform(a[:, :2]), axis=0)[0]
        k = 26 / (math.hypot(dx, dy) or 1)  # a 26-point arrow along true north on the screen
        tip = (0.95, 0.86)
        ax.annotate('', xy=tip, xytext=(-k * dx, -k * dy), xycoords='axes fraction', textcoords='offset points',
                    arrowprops=dict(arrowstyle='-|>', color='black', lw=1.4, mutation_scale=12, shrinkA=0, shrinkB=0))
        ax.text(tip[0], tip[1] + 0.015, 'N', transform=ax.transAxes, ha='center', va='bottom', fontsize=10, fontweight='bold')
    h, l = ax.get_legend_handles_labels()
    if legend and h:
        kw = dict(frameon=False, fontsize=10)
        if legend == 'below':
            kw.update(loc='upper center', bbox_to_anchor=(0.5, -0.25 if bottom else -0.03), ncols=min(len(h), 4))
        else:
            kw.update(loc='center left', bbox_to_anchor=(1.03, 0.5))
        kw.update(legend_kw or {})
        ax.legend(h, l, **kw)
    return gl
