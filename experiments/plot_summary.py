"""
Comparison figure for the experiment summary (HydroClaw publication style).

Panel a: fraction of published table cells reproduced, per task and arm.
Panel b: weighted tokens per run (log scale), per task and arm.
Warm runs are drawn as hatched bars next to their cold counterpart.

usage: python plot_summary.py <summary.csv> <out_dir>
"""
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'compute', 'skills', '_shared'))
from hydro_style import apply_publication_style, finalize_figure, PALETTE  # noqa: E402

ARM_COLORS = {
    'claude-scaffold': PALETTE['blue_main'],
    'claude-control': PALETTE['red_strong'],
    'endpoint-scaffold': PALETTE['teal'],
    'endpoint-control': PALETTE['tan'],
}
ARM_LABELS = {
    'claude-scaffold': 'Claude + HydroClaw',
    'claude-control': 'Claude, scaffold off',
    'endpoint-scaffold': 'Lab model + HydroClaw',
    'endpoint-control': 'Lab model, scaffold off',
}


def main(csv_path, out_dir):
    df = pd.read_csv(csv_path)
    tasks = (df.sort_values(['difficulty', 'task'])['task'].drop_duplicates().tolist())
    bars = [(a, c) for a in ARM_COLORS for c in ('cold', 'warm') if ((df.arm == a) & (df.condition == c)).any()]
    apply_publication_style(font_size=14, axes_linewidth=2)
    import matplotlib.pyplot as plt
    fig, axes = plt.subplots(2, 1, figsize=(max(8, 1.6 * len(tasks) + 3), 8), sharex=True)
    x = np.arange(len(tasks))
    width = 0.8 / max(1, len(bars))
    for i, (arm, cond) in enumerate(bars):
        sub = df[(df.arm == arm) & (df.condition == cond)].set_index('task').reindex(tasks)
        kw = dict(color=ARM_COLORS[arm], edgecolor='black', linewidth=1.0, hatch='//' if cond == 'warm' else None,
                  label=f"{ARM_LABELS[arm]}{' (reused library)' if cond == 'warm' else ''}")
        offset = (i - (len(bars) - 1) / 2) * width
        axes[0].bar(x + offset, 100 * sub['fraction'].fillna(0), width, **kw)
        axes[1].bar(x + offset, sub['tokens'].fillna(0), width, **kw)
    axes[0].set_ylabel('Published cells\nreproduced (%)')
    axes[0].set_ylim(0, 105)
    axes[1].set_ylabel('Weighted tokens\nper run')
    axes[1].set_yscale('log')
    axes[1].set_xticks(x)
    axes[1].set_xticklabels(tasks, rotation=30, ha='right')
    for ax, letter in zip(axes, 'ab'):
        ax.text(-0.08, 1.02, f'({letter})', transform=ax.transAxes, fontweight='bold')
    axes[0].legend(loc='lower left', ncol=2, frameon=False, fontsize=11)
    finalize_figure(fig, os.path.join(out_dir, 'comparison.png'), formats=['png', 'pdf'])


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
