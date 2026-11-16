# HydroClaw library script: dynamically dimensioned search (DDS; Tolson and Shoemaker 2007) calibration
# of SNOW-17 parameters against observed SWE (capability model.calibrate, method calib.dds). The model is
# the library's SNOW-17 container method (snow.snow17@container:awiciroh/ciroh-ngen-image); candidates are
# evaluated in batches, each batch one ngen run in which every candidate is its own catchment
# (compute/skills/_shared/snow17_batch.py), so max_evaluations runs need about max_evaluations/batch_size
# container starts. The objectives are spotpy's (spotpy.objectivefunctions: kge, nse, rmse).
#
# DDS as in spotpy.algorithms.dds: start from the default parameters; candidate i perturbs each parameter
# with probability 1 - ln(i)/ln(m) (at least one), by N(0, r (high - low)), r = 0.2, reflected at the
# bounds (to the bound when the reflection leaves the range); the best candidate replaces the current
# solution when it improves the objective. Batched: the candidates of a batch are all drawn from the
# current best with consecutive i; batch_size 1 is sequential DDS. Candidates with mfmin > mfmax are
# infeasible (not run, never accepted). Scores use the calibration water years only; the default and the
# best sets are then run over the whole record and scored on calibration and validation years.
#
# Inputs: file (forcing CSV: date, precipitation, air temperature; SNOTEL columns are recognised),
# observed (SWE; default the swe/wteq column of file), model. Params: parameters {name: [low, high]},
# fixed {name: value, adc: [11]}, latitude, elevation (m), objective (kge | nse | rmse), max_evaluations
# (1000), batch_size (20), calibration_years / validation_years (water years; default first two thirds /
# the rest), observed_lag_days (1: SNOTEL WTEQ is start-of-day, so day D's forcing pairs with D+1 SWE),
# seed, start, end.
import json
from pathlib import Path

import numpy as np
import pandas as pd
from hydroclaw import inputs, out, emit, complete, fail
from snow17_batch import DDSCandidates, prepare, bounds_of, metrics, season_stats, water_years, ORDER

p = inputs()
C = prepare(p, out)
names, lo, hi = bounds_of(p.get('parameters'))
objective = str(p.get('objective') or 'kge').lower()
if objective not in ('kge', 'nse', 'rmse'):
    fail(f"objective must be kge, nse or rmse, got '{objective}'")
sign = -1.0 if objective == 'rmse' else 1.0
m = int(p.get('max_evaluations') or p.get('iterations') or 1000)
B = int(p.get('batch_size') or 20)
if m < 2 or B < 1:
    fail('max_evaluations must be at least 2 and batch_size at least 1')
seed = int(p.get('seed') if p.get('seed') not in (None, '') else 17)
r = 0.2
base = C['base']
x_def = np.array([base[n] for n in names], dtype=float)
clipped = [n for n, v, a, b in zip(names, x_def, lo, hi) if not a <= v <= b]
x_best = np.clip(x_def, lo, hi)
hist = []
gen = DDSCandidates(lo, hi, m, seed, r)


def as_set(x):
    return {**base, **dict(zip(names, map(float, x)))}


def evaluate(X, tag):
    sets = [as_set(x) for x in X]
    ok = [s['mfmin'] <= s['mfmax'] for s in sets]
    scores = np.full(len(X), -np.inf)
    run = [s for s, k in zip(sets, ok) if k]
    if run:
        swe, days = C['runner'].run(run)
        it = iter(range(len(run)))
        for i, k in enumerate(ok):
            if k:
                mt = metrics(swe[next(it)], days, C, C['cal'])
                if mt is None:
                    fail('fewer than 10 observed days in the calibration years')
                scores[i] = sign * mt[objective]
    for x, s, k in zip(X, scores, ok):
        hist.append({'evaluation': len(hist) + 1, 'batch': tag, **dict(zip(names, map(float, x))),
                     objective: (sign * s) if np.isfinite(s) else None, 'feasible': k})
    return scores


f_best = evaluate([x_best], 0)[0]
used, batch = 1, 0
while used < m:
    k = min(B, m - used)
    X = []
    for c in range(k):
        x = gen.draw(x_best, used + c)
        X.append(x)
    batch += 1
    sc = evaluate(X, batch)
    j = int(np.argmax(sc))
    if sc[j] > f_best:
        f_best, x_best = sc[j], X[j]
    used += k
    emit(type='progress', message=f'DDS batch {batch}: {used}/{m} evaluations, best {objective} {sign * f_best:.4f}')
if not np.isfinite(f_best):
    fail('no feasible parameter set was scored')

best = as_set(x_best)
swe, days = C['runner'].run([base, best])
res = {}
for lab, s in (('default', swe[0]), ('calibrated', swe[1])):
    res[lab] = {'calibration': metrics(s, days, C, C['cal']), 'validation': metrics(s, days, C, C['val']) if C['val'] else None,
                'seasons': season_stats(pd.Series(s, index=days), water_years(days, C['m0']))}
obs = C['obs'].reindex(days)
sp = out('snow17_dds_swe.csv')
pd.DataFrame({'date': days.strftime('%Y-%m-%d'), 'observed_swe_mm': obs.round(1).to_numpy(), 'default_swe_mm': np.round(swe[0], 2),
              'calibrated_swe_mm': np.round(swe[1], 2)}).to_csv(sp, index=False)
hp = out('snow17_dds_history.csv')
pd.DataFrame(hist).to_csv(hp, index=False)
record = {'algorithm': 'DDS (Tolson and Shoemaker 2007), batched; spotpy objective functions', 'objective': objective,
          'best': {n: float(v) for n, v in zip(names, x_best)}, 'all': {**best, 'adc': C['adc']},
          'default': {**base, 'adc': C['adc']}, 'default_sources': C['sources'], 'bounds': {n: [float(a), float(b)] for n, a, b in zip(names, lo, hi)},
          'default_clipped_to_bounds': clipped, 'latitude': C['lat'], 'elevation_m': C['elev'], 'image': C['image'],
          'calibration_years': C['cal'], 'validation_years': C['val'], 'split': C['split'], 'observed_lag_days': C['lag'],
          'evaluations': len(hist), 'feasible': int(sum(h['feasible'] for h in hist)), 'batch_size': B, 'seed': seed, 'r': r,
          'container_starts': C['runner'].launches, 'results': res}
pp = out('snow17_dds_parameters.json')
Path(pp).write_text(json.dumps(record, indent=2, default=str), encoding='utf-8')
complete({'output_file': sp, 'outputs': {'parameters': pp, 'history': hp}, 'objective': objective,
          'best_objective': float(sign * f_best), 'parameters': record['best'], 'evaluations': len(hist),
          'container_starts': C['runner'].launches, 'calibration_years': C['cal'], 'validation_years': C['val'],
          'default': {k: v for k, v in res['default'].items() if k != 'seasons'},
          'calibrated': {k: v for k, v in res['calibrated'].items() if k != 'seasons'},
          'function': 'DDS (spotpy.algorithms.dds procedure, batched) + spotpy.objectivefunctions; SNOW-17 in ngen (awiciroh/ciroh-ngen-image)'})
