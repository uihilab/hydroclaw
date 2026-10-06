"""
compute/skills/_shared/hydro_style.py
───────────────────────────────────────
Shared matplotlib styling for every plot-producing compute skill — so a
static research chart reads as the same visual system as the rest of the
app, not a one-off. The palette below is the exact same one used elsewhere
in this app for signal/severity coloring (emergency/warning/moderate/watch
colors), so a chart and a live dashboard agree on what "red" means.

Usage in a skill's run.py:
    import sys, os
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '_shared'))
    from hydro_style import apply_style, CATEGORICAL, SEVERITY

    apply_style()
    ax.plot(x, y, color=CATEGORICAL[0])
"""

# Categorical palette for multi-series plots (order matters — first series
# gets CATEGORICAL[0], etc.). Same blue-forward palette already used by
# hydro-plot-timeseries's 'hydro' style.
CATEGORICAL = ['#0284c7', '#0891b2', '#059669', '#7c3aed', '#dc2626', '#d97706']

# Severity/status colors — identical values used for signal severity
# elsewhere in this app, so "red" means the same thing in a chart as it
# does in a live status badge.
SEVERITY = {
    'emergency': '#ef4444',
    'warning':   '#f97316',
    'moderate':  '#f59e0b',
    'watch':     '#eab308',
    'none':      '#10b981',
}


def apply_style():
    """Call once, before creating any figure. Sets matplotlib rcParams —
    clean gridlines, readable fonts, no unnecessary chart border, 150dpi."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt

    plt.rcParams.update({
        'figure.dpi': 150,
        'savefig.dpi': 150,
        'font.size': 11,
        'axes.titlesize': 14,
        'axes.titleweight': 'bold',
        'axes.labelsize': 11,
        'axes.edgecolor': '#94a3b8',
        'axes.linewidth': 0.8,
        'axes.grid': True,
        'grid.alpha': 0.25,
        'grid.linestyle': '--',
        'grid.linewidth': 0.6,
        'legend.frameon': True,
        'legend.framealpha': 0.85,
        'legend.fontsize': 9,
        'xtick.labelsize': 8,
        'ytick.labelsize': 9,
        'axes.prop_cycle': matplotlib.cycler(color=CATEGORICAL),
    })
