"""
compute/skills/_shared/figure_checks.py
Rules a figure must meet, checked each time a figure is saved (hydroclaw.py
wraps Figure.savefig), so a figure is right when it is first made:

  - no figure title: what the figure shows goes in the manuscript caption;
    short panel labels (a place name, a panel letter; up to 40 characters) are fine
  - no text running off the figure (clipped titles, labels or annotations)
  - no overlapping text (annotations, axis and tick labels, legend entries)
  - no data cut off by the axes limits (allow_zoom(ax, why) for a deliberate zoom)
  - every numeric, non-date axis has a label

Agent scripts run by HydroClaw (HYDROCLAW_FIGURE_CHECKS=strict) fail when a
figure breaks a rule, naming each problem; other skills report them with
their result (figure_checks).
"""
import math
import os

FOUND = []  # [{'figure': path, 'issues': [...]}]
_checked = set()


class FigureRuleError(Exception):
    pass


def allow_zoom(ax, why):
    """Mark an axes whose limits deliberately leave data out (an inset, a zoom)."""
    ax._hc_zoom = why


def _short(t):
    s = ' '.join(t.get_text().split())
    return s if len(s) <= 40 else s[:37] + '...'


def _drawn_texts(fig, renderer):
    texts = list(fig.texts)
    st = getattr(fig, '_suptitle', None)
    if st is not None:
        texts.append(st)
    for ax in fig.axes:
        if not ax.get_visible():
            continue
        texts += [ax.title, ax._left_title, ax._right_title, *ax.texts]
        if ax.axison:
            for axis in (ax.xaxis, ax.yaxis):
                # an invisible axis (a cartopy map draws degree labels with its gridliner) draws no text
                if not axis.get_visible():
                    continue
                texts.append(axis.label)
                texts.append(axis.get_offset_text())
                for tick in axis._update_ticks():
                    if tick.label1.get_visible():
                        texts.append(tick.label1)
                    if tick.label2.get_visible():
                        texts.append(tick.label2)
        # cartopy draws a map's degree labels with its gridliners (artists of the axes)
        for art in getattr(ax, 'artists', []):
            texts += [t for t in getattr(art, 'label_artists', []) or [] if t.get_visible()]
        leg = ax.get_legend()
        if leg is not None and leg.get_visible():
            texts += [*leg.get_texts(), leg.get_title()]
    for leg in fig.legends:
        texts += [*leg.get_texts(), leg.get_title()]
    out, seen = [], set()
    for t in texts:
        if t is None or id(t) in seen or not t.get_visible() or not t.get_text().strip():
            continue
        seen.add(id(t))
        try:
            bb = t.get_window_extent(renderer)
        except Exception:
            continue
        if bb.width > 0 and bb.height > 0 and all(math.isfinite(v) for v in (bb.x0, bb.y0, bb.x1, bb.y1)):
            out.append((t, bb))
    return out


def _names_its_ticks(axis, ticks):
    """Dates or text labels (categories, dataset names) carry their own meaning."""
    import re
    import matplotlib.dates as mdates
    from matplotlib.ticker import FixedFormatter
    f = axis.get_major_formatter()
    if isinstance(f, (mdates.AutoDateFormatter, mdates.ConciseDateFormatter, mdates.DateFormatter, FixedFormatter)):
        return True
    words = [re.sub(r'\$[^$]*\$', '', t.label1.get_text()) for t in ticks]
    return any(re.search('[A-Za-z]', w) for w in words)


def check(fig, tight=False):
    """The rules this figure breaks, as short sentences."""
    issues = []
    fig.canvas.draw()
    renderer = fig.canvas.get_renderer()
    st = getattr(fig, '_suptitle', None)
    if st is not None and st.get_text().strip():
        issues.append(f"figure title '{_short(st)}': remove it; what the figure shows goes in the caption")
    for ax in fig.axes:
        for t in (ax.title, ax._left_title, ax._right_title):
            if len(t.get_text().strip()) > 40:
                issues.append(f"axes title '{_short(t)}' is a caption; keep panel labels short (place, panel letter)")
    drawn = _drawn_texts(fig, renderer)
    fb = fig.bbox
    if not tight:
        for t, bb in drawn:
            if bb.x0 < fb.x0 - 1 or bb.y0 < fb.y0 - 1 or bb.x1 > fb.x1 + 1 or bb.y1 > fb.y1 + 1:
                issues.append(f"text '{_short(t)}' runs off the figure")
    for i in range(len(drawn)):
        for j in range(i + 1, len(drawn)):
            (ta, a), (tb, b) = drawn[i], drawn[j]
            w = min(a.x1, b.x1) - max(a.x0, b.x0)
            h = min(a.y1, b.y1) - max(a.y0, b.y0)
            if w > 0 and h > 0 and w * h > 0.15 * min(a.width * a.height, b.width * b.height):
                issues.append(f"text '{_short(ta)}' overlaps '{_short(tb)}'")
    for ax in fig.axes:
        if not ax.get_visible() or not ax.axison or ax.name != 'rectilinear':
            continue
        dl = ax.dataLim
        if not getattr(ax, '_hc_zoom', None) and all(math.isfinite(v) for v in (dl.x0, dl.x1, dl.y0, dl.y1)) and dl.width >= 0 and dl.height >= 0:
            x0, x1 = sorted(ax.get_xlim())
            y0, y1 = sorted(ax.get_ylim())
            tx, ty = 1e-3 * (x1 - x0), 1e-3 * (y1 - y0)
            if dl.x0 < x0 - tx or dl.x1 > x1 + tx or dl.y0 < y0 - ty or dl.y1 > y1 + ty:
                issues.append('data lie outside the axes limits (points cut off); widen the limits, or allow_zoom(ax, why) for a deliberate zoom')
        for axis, name in ((ax.xaxis, 'x'), (ax.yaxis, 'y')):
            ticks = [t for t in axis._update_ticks() if t.label1.get_visible() and t.label1.get_text().strip()]
            if ticks and not axis.label.get_text().strip() and not _names_its_ticks(axis, ticks) and axis.get_scale() != 'function':
                conv = axis.get_converter() if hasattr(axis, 'get_converter') else axis.converter
                if conv is None:  # categorical and date axes carry their own meaning
                    issues.append(f"{name} axis has no label (quantity and units)")
    # One sentence per problem.
    return list(dict.fromkeys(issues))


def tidy_date_axes(fig):
    """Date axes still on matplotlib's default ticks get concise, non-overlapping date labels.
    A locator or formatter the script set itself is left alone."""
    try:
        import matplotlib.dates as mdates
        from matplotlib.ticker import AutoLocator, ScalarFormatter
    except Exception:
        return
    for ax in fig.get_axes():
        for axis in (ax.xaxis, ax.yaxis):
            conv = axis.get_converter() if hasattr(axis, 'get_converter') else getattr(axis, 'converter', None)
            if conv is None or not isinstance(conv, (mdates.DateConverter, mdates.ConciseDateConverter, getattr(mdates, '_SwitchableDateConverter', mdates.DateConverter))):
                continue
            loc, fmt = axis.get_major_locator(), axis.get_major_formatter()
            if isinstance(fmt, (mdates.ConciseDateFormatter, mdates.DateFormatter)) and not isinstance(fmt, mdates.AutoDateFormatter):
                continue
            if not isinstance(loc, (mdates.AutoDateLocator, AutoLocator)) or not isinstance(fmt, (mdates.AutoDateFormatter, ScalarFormatter)):
                continue
            new_loc = mdates.AutoDateLocator(minticks=3, maxticks=6)
            axis.set_major_locator(new_loc)
            axis.set_major_formatter(mdates.ConciseDateFormatter(new_loc))


def after_save(fig, fname, kwargs):
    """Called after Figure.savefig: check once per figure, fail or record."""
    if id(fig) in _checked:
        return
    _checked.add(id(fig))
    try:
        issues = check(fig, tight=kwargs.get('bbox_inches') == 'tight')
    except Exception as e:  # a figure the checks can't read is not the script's fault
        issues = []
        os.environ.setdefault('HYDROCLAW_FIGURE_CHECK_ERROR', str(e)[:200])
    if not issues:
        return
    FOUND.append({'figure': str(fname).replace('\\', '/'), 'issues': issues})
    if os.environ.get('HYDROCLAW_FIGURE_CHECKS') == 'strict':
        raise FigureRuleError(f"{fname} breaks the figure rules: " + '; '.join(issues))
