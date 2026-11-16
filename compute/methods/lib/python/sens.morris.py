# HydroClaw library script: Morris elementary-effects screening (Morris 1991; mu* of Campolongo et al.
# 2007) of SNOW-17 parameters with SALib (capability sensitivity.parameters, method sens.morris).
# SALib.sample.morris draws n_trajectories one-at-a-time trajectories on a num_levels grid of the ranges
# (n_trajectories x (k + 1) runs); every run of a chunk (batch_size, default all) is one catchment of one
# ngen run of the SNOW-17 container method (compute/skills/_shared/snow17_batch.py). SALib.analyze.morris
# gives mu, mu*, sigma and the bootstrap interval of mu* per parameter and output.
#
# Outputs per run, over the calibration water years: kge (daily SWE against the observed, spotpy), and
# the means over water years of peak_swe (mm), peak_swe_date and melt_out_date (day of water year; melt-
# out is the first day after the peak with SWE <= 1 mm). An output undefined in some run (no melt-out in
# a season) is left out and named in the result.
#
# Inputs: file, observed, model as calib.dds. Params: ranges {name: [low, high]}; parameters (the
# calibrated parameter JSON of calib.dds, or a mapping): values for parameters not varied; fixed;
# latitude, elevation; outputs; n_trajectories (20); num_levels (4); batch_size; seed;
# calibration_years / validation_years; observed_lag_days (1).
import json
from pathlib import Path

import numpy as np
import pandas as pd
from SALib.analyze import morris as morris_analyze
from SALib.sample import morris as morris_sample
from hydroclaw import inputs, out, emit, complete, fail
from snow17_batch import prepare, bounds_of, metrics, season_stats, water_years

p = inputs()
C = prepare(p, out)
names, lo, hi = bounds_of(p.get('ranges') or p.get('parameters'))
base = dict(C['base'])
given = p.get('parameters')
if isinstance(given, str) and given.lower().endswith('.json'):
    rec = json.loads(Path(given).read_text(encoding='utf-8'))
    allp = rec.get('all') or rec
    base.update({k: float(v) for k, v in allp.items() if k in base})
    base_source = f'calibrated parameters ({Path(given).name})'
elif isinstance(given, dict) and p.get('ranges'):
    base.update({k: float(v) for k, v in given.items() if k in base and not isinstance(v, (list, tuple))})
    base_source = 'given parameters'
else:
    base_source = 'SNOW-17 defaults'
WANT = ['kge', 'peak_swe', 'peak_swe_date', 'melt_out_date']
outs = [str(x) for x in (p.get('outputs') or WANT)]
bad = [o for o in outs if o not in WANT]
if bad:
    fail(f'outputs {bad} are not available; use {WANT}')
r = int(p.get('n_trajectories') or 20)
levels = int(p.get('num_levels') or 4)
seed = int(p.get('seed') if p.get('seed') not in (None, '') else 17)
if r < 2:
    fail('n_trajectories must be at least 2')
problem = {'num_vars': len(names), 'names': names, 'bounds': [[float(a), float(b)] for a, b in zip(lo, hi)]}
X = morris_sample.sample(problem, N=r, num_levels=levels, seed=seed)
B = int(p.get('batch_size') or len(X))
Y = {o: np.full(len(X), np.nan) for o in outs}
for a in range(0, len(X), B):
    sets = [{**base, **dict(zip(names, map(float, x)))} for x in X[a:a + B]]
    swe, days = C['runner'].run(sets)
    wy = water_years(days, C['m0'])
    for j, s in enumerate(swe):
        i = a + j
        if 'kge' in outs:
            mt = metrics(s, days, C, C['cal'])
            Y['kge'][i] = mt['kge'] if mt else np.nan
        st = season_stats(pd.Series(s, index=days), wy)
        st = [v for y, v in st.items() if y in C['cal']]
        for o in ('peak_swe', 'peak_swe_date', 'melt_out_date'):
            if o in outs:
                vals = [v[o] for v in st]
                Y[o][i] = np.nan if (not vals or any(np.isnan(vals))) else float(np.mean(vals))
    emit(type='progress', message=f'Morris: {min(a + B, len(X))}/{len(X)} runs')
rows, skipped = [], {}
for o in outs:
    if np.isnan(Y[o]).any():
        skipped[o] = f'undefined in {int(np.isnan(Y[o]).sum())} of {len(X)} runs'
        continue
    Si = morris_analyze.analyze(problem, X, Y[o], num_levels=levels, conf_level=0.95, num_resamples=1000, seed=seed)
    for k, n in enumerate(names):
        rows.append({'output': o, 'parameter': n, 'mu': float(Si['mu'][k]), 'mu_star': float(Si['mu_star'][k]),
                     'sigma': float(Si['sigma'][k]), 'mu_star_conf': float(Si['mu_star_conf'][k])})
if not rows:
    fail(f'no output could be analysed: {skipped}')
tab = pd.DataFrame(rows)
tab['rank'] = tab.groupby('output')['mu_star'].rank(ascending=False, method='min').astype(int)
path = out('morris_indices.csv')
tab.sort_values(['output', 'rank']).to_csv(path, index=False)
sp = out('morris_samples.csv')
pd.concat([pd.DataFrame(X, columns=names), pd.DataFrame(Y)], axis=1).to_csv(sp, index=False)
top = {o: g.sort_values('mu_star', ascending=False)['parameter'].head(3).tolist() for o, g in tab.groupby('output')}
complete({'output_file': path, 'outputs': {'samples': sp}, 'runs': int(len(X)), 'n_trajectories': r, 'num_levels': levels,
          'parameters_varied': names, 'base_parameters': base_source, 'calibration_years': C['cal'], 'skipped_outputs': skipped,
          'most_influential': top, 'container_starts': C['runner'].launches, 'mfmin_above_mfmax_runs': int(sum(
              1 for x in X if dict(zip(names, x)).get('mfmin', base['mfmin']) > dict(zip(names, x)).get('mfmax', base['mfmax']))),
          'function': 'SALib.sample.morris.sample + SALib.analyze.morris.analyze; SNOW-17 in ngen (awiciroh/ciroh-ngen-image)'})
