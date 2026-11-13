# HydroClaw generic method caller (Python). The library entry's call spec names one
# function of an established package and how the step's inputs map onto its arguments;
# this caller reads the step's data files, makes that one call and writes the result.
# No method code is written per method, and none by the agent.
#
# Spec: { "function": "pkg.module.fn", "args": [ref, ...], "kwargs": {name: ref},
#         "result": "record" | "series" | "frame", "name": "<output column or file stem>",
#         "fields": {out_name: "attr.path"} (optional, for record results) }
# Refs: "$values:<key>[:<column>]"  1-D float array of a column of the CSV given as input <key>, gaps dropped
#       "$series:<key>[:<column>]"  pandas Series indexed by date, gaps kept
#       "$frame:<key>"              the whole table
#       "$dates:<key>"              the date column
#       "$param:<name>"             a capability parameter (left out when the step does not give it)
#       "$prob:<name>", "$exceed:<name>"  1-1/T and 1/T of the return periods in a parameter
#       "$values:<key>@<other>"     values of <key> on the dates where <other> also has a value
#       "$before:<key>", "$after:<key>"   values before / from the split_date parameter
#       "$values:<key>:<col>&<col2>"  values of <col> on rows where <col2> also has a value
#       "$t:<key>"                  days since the first value, on the same rows as $values
#       "$neg:<key>:<col>"          the column times -1
#       "$one_minus:<name>", "$conf:<name>"  1 - p of a parameter (probabilities, confidence level)
#       "$npfn:<name>"              the numpy statistic a parameter names ("mean", "median")
#       "$path:<key>"               an input file's absolute path (raster and vector tools)
#       "$out:<file name>"          an output file of the step; result "file" reports it
#       "$prev"                     the previous call's result (in "then")
# Column names may carry a unit suffix: "skew_surge" finds skew_surge_m.
#       anything else               a literal
# "then": [{"function": ..., "args", "kwargs"} | {"method": name, "args", "kwargs"} | {"attr": name} |
#          {"splat": true, "function": ...}]   further calls on the result ("splat" passes a tuple result as
#          leading arguments), e.g. fit a distribution, then compute its quantiles.
import importlib, json, os
import numpy as np
import pandas as pd

SPEC = json.loads("{\"function\":\"requests.get\",\"args\":[\"https://mesonet.agron.iastate.edu/api/1/ffg_bypoint.json\"],\"kwargs\":{\"params\":{\"lat\":\"$param:lat\",\"lon\":\"$param:lon\",\"valid\":\"$param:valid\"},\"timeout\":60},\"then\":[{\"method\":\"json\"},{\"attr\":\"ffg\"},{\"function\":\"pandas.DataFrame\",\"args\":[\"$prev\"]}],\"result\":\"frame\",\"columns\":[\"step_range\",\"duration_hours\",\"flash_flood_guidance_mm\"],\"name\":\"flash_flood_guidance\"}")
p = inputs()
# Step parameters the spec never reads are reported with the result, not dropped silently.
import re as _re
_named = {b for m in _re.findall(r'\$\w+:([^"\]]+)', json.dumps(SPEC)) for b in _re.split(r'[:@&]', m)}
IGNORED = sorted(k for k in p if k not in _named and not k.endswith('_column') and k not in ('column', 'split_date'))
_complete = complete


def complete(result):
    _complete({**result, **({'ignored_params': IGNORED} if IGNORED else {})})
_tables = {}


def table(key):
    if key not in _tables:
        path = p.get(key)
        if not path:
            fail(f"input '{key}' is missing; this method reads it")
        try:
            d = pd.read_csv(path)
        except Exception as e:
            fail(f"cannot read input '{key}' ({path}): {e}")
        dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
        if dc is not None:
            d[dc] = pd.to_datetime(d[dc], errors='coerce')
            d = d.set_index(dc).sort_index()
        _tables[key] = d
    return _tables[key]


def column(key, col=None):
    d = table(key)
    col = col or p.get(f'{key}_column') or p.get('column')
    if col and col not in d.columns:
        # files name columns with a unit suffix (skew_surge_m for skew_surge)
        cand = [c for c in d.columns if str(c).startswith(col + '_')]
        if len(cand) == 1:
            col = cand[0]
        elif p.get(f'{key}_column') in d.columns:
            # the call spec's default column is absent: the plan names the file's own column
            col = p.get(f'{key}_column')
    if col:
        if col not in d.columns:
            fail(f"input '{key}' has no column '{col}' (columns: {', '.join(map(str, d.columns))})")
        return pd.to_numeric(d[col], errors='coerce'), col
    num = [c for c in d.columns if pd.api.types.is_numeric_dtype(d[c])]
    if len(num) > 1:
        # a file named for its variable (skew_surge.csv) holds it in that column (skew_surge_m)
        stem = os.path.splitext(os.path.basename(str(p.get(key, ''))))[0]
        named = [c for c in num if str(c) == stem or str(c).startswith(stem + '_')]
        if len(named) == 1:
            return d[named[0]], named[0]
    if len(num) != 1:
        fail(f"input '{key}' has {len(num)} numeric columns ({', '.join(map(str, num))}); give the column to use as '{key}_column'")
    return d[num[0]], num[0]


MISSING = object()


def resolve(ref):
    if isinstance(ref, list):
        return [resolve(r) for r in ref]
    if isinstance(ref, dict):
        return {k: v for k, v in ((k, resolve(r)) for k, r in ref.items()) if v is not MISSING}
    if not isinstance(ref, str) or not ref.startswith('$'):
        return ref
    if ref == '$prev':
        return STATE['prev']
    kind, _, rest = ref[1:].partition(':')
    key, _, col = rest.partition(':')
    if kind == 'param':
        return p[key] if p.get(key) is not None else MISSING
    if kind == 'prob':      # non-exceedance probabilities of the return periods in a parameter
        if p.get(key) is None:
            return MISSING
        return 1 - 1 / np.atleast_1d(np.asarray(p[key], dtype=float))
    if kind == 'exceed':    # exceedance probabilities 1/T of the return periods in a parameter
        if p.get(key) is None:
            return MISSING
        return 1 / np.atleast_1d(np.asarray(p[key], dtype=float))
    if kind == 'one_minus':  # 1 - p, e.g. exceedance to non-exceedance probability
        return MISSING if p.get(key) is None else 1 - np.atleast_1d(np.asarray(p[key], dtype=float))
    if kind == 'conf':      # confidence level 1 - alpha
        return MISSING if p.get(key) is None else 1 - float(p[key])
    if kind == 'npfn':      # a numpy statistic named by a parameter ("mean", "median", "std")
        if p.get(key) is None:
            return MISSING
        if not hasattr(np, str(p[key])):
            fail(f"'{key}' must name a numpy statistic, got {p[key]}")
        return getattr(np, str(p[key]))
    if kind == 'path':      # an input file's absolute path (raster and vector tools read files themselves)
        if not p.get(key):
            fail(f"input '{key}' is missing; this method reads it")
        return os.path.abspath(p[key])
    if kind == 'out':       # an output file of this step (absolute path in the output folder)
        path = os.path.abspath(out(key))
        STATE['outs'].append(path)
        return path
    if kind == 'frame':
        return table(key)
    if kind == 'dates':
        return table(key).index
    key, _, other = key.partition('@')   # "<key>@<other>": only dates where both inputs have values
    col, _, partner = col.partition('&')  # "<column>&<column2>": only rows where both columns have values
    s, _ = column(key, col or None)
    if partner:
        s = s[column(key, partner)[0].notna()]
    if kind == 'neg':       # the column times -1 (e.g. depth to height z for TEOS-10)
        return -s.dropna().to_numpy(dtype=float)
    if other:
        o, _ = column(other)
        both = pd.concat([s, o], axis=1, join='inner').dropna()
        if len(both) < 3:
            fail(f"inputs '{key}' and '{other}' share fewer than 3 dates with values")
        s = both.iloc[:, 0]
    if kind in ('before', 'after'):     # split at the split_date parameter
        if not p.get('split_date'):
            fail("this method compares two periods; give 'split_date' or a second input")
        cut = pd.Timestamp(p['split_date'])
        s = s[s.index < cut] if kind == 'before' else s[s.index >= cut]
        kind = 'values'
    if kind == 'series':
        return s
    if kind == 't':         # time in days since the first value, on the same dates as $values
        idx = s.dropna().index
        if not isinstance(idx, pd.DatetimeIndex):
            fail(f"input '{key}' has no date column")
        return ((idx - idx[0]) / pd.Timedelta(days=1)).to_numpy(dtype=float)
    if kind == 'values':
        v = s.dropna().to_numpy(dtype=float)
        if not len(v):
            fail(f"input '{key}' has no values")
        return v
    fail(f'unknown reference {ref}')


STATE = {'prev': None, 'outs': []}


def function(name):
    parts = name.split('.')
    for i in range(len(parts) - 1, 0, -1):
        try:
            obj = importlib.import_module('.'.join(parts[:i]))
        except ImportError:
            continue
        for a in parts[i:]:
            obj = getattr(obj, a)
        return obj
    fail(f'cannot import {name}')


def plain(x, depth=0):
    if depth > 4:
        return str(x)
    if isinstance(x, (np.floating, np.integer, np.bool_)):
        return x.item()
    if isinstance(x, np.ndarray):
        return x.tolist()
    if isinstance(x, (pd.Series, pd.Index)):
        return x.tolist()
    if isinstance(x, (str, int, float, bool)) or x is None:
        return x
    if isinstance(x, type) or callable(x):
        return None
    if isinstance(x, dict):
        return {str(k): plain(v, depth + 1) for k, v in x.items()}
    if isinstance(x, (list, tuple)) and not hasattr(x, '_asdict'):
        return [plain(v, depth + 1) for v in x]
    if hasattr(x, '_asdict'):
        return {k: plain(v, depth + 1) for k, v in x._asdict().items() if not k.startswith('_')}
    # scipy result objects: their public numeric attributes
    fields = {k: getattr(x, k) for k in ('statistic', 'pvalue', 'df', 'statistic_location', 'statistic_sign') if hasattr(x, k)}
    if not fields and hasattr(x, '__dict__'):
        fields = {k: v for k, v in vars(x).items() if not k.startswith('_')}
    fields = {k: plain(v, depth + 1) for k, v in fields.items()}
    return {k: v for k, v in fields.items() if v is not None} if fields else str(x)


args = [a for a in resolve(SPEC.get('args', [])) if a is not MISSING]
kwargs = resolve(SPEC.get('kwargs', {}))
fn = function(SPEC['function'])
try:
    res = fn(*args, **kwargs)
except Exception as e:
    fail(f"{SPEC['function']} failed: {type(e).__name__}: {e}")
for step in SPEC.get('then', []):
    STATE['prev'] = res
    what = step.get('function') or step.get('method') or step.get('attr')
    try:
        if 'attr' in step:
            res = res[step['attr']] if isinstance(res, dict) else getattr(res, step['attr'])
            continue
        a = [x for x in resolve(step.get('args', [])) if x is not MISSING]
        k = resolve(step.get('kwargs', {}))
        if 'method' in step:
            res = getattr(res, step['method'])(*a, **k)
        else:
            lead = list(res) if step.get('splat') else []
            res = function(step['function'])(*lead, *a, **k)
    except Exception as e:
        fail(f"{what} failed: {type(e).__name__}: {e}")

name = SPEC.get('name', 'result')
kind = SPEC.get('result', 'record')
if kind == 'file':      # the tool wrote its result to the "$out:" path(s)
    made = [f for f in STATE['outs'] if os.path.exists(f)]
    if not made:
        fail(f"{SPEC['function']} wrote none of its output files ({', '.join(STATE['outs'])}); returned {res!r}")
    complete({'output_file': made[-1], 'outputs': made, 'function': SPEC['function']})
if kind == 'series':
    ref = next((r for r in SPEC.get('args', []) if isinstance(r, str) and r[:8] in ('$values:', '$series:')), None)
    if ref is None:
        fail('a series result needs a $values or $series argument')
    bits = ref.split(':')
    s, col = column(bits[1].split('@')[0], bits[2] if len(bits) > 2 else None)
    if isinstance(res, pd.Series) and len(res) == len(s):
        res = res.to_numpy()
    vals = np.asarray(res, dtype=float).ravel()
    base = s.dropna() if len(vals) == s.dropna().size else s
    if len(vals) != len(base):
        fail(f"{SPEC['function']} returned {len(vals)} values for {len(base)} inputs")
    frame = pd.DataFrame({col: base.to_numpy(), name: vals}, index=base.index)
    path = out(f'{name}.csv')
    frame.to_csv(path, index_label='date' if isinstance(frame.index, pd.DatetimeIndex) else 'index')
    complete({'output_file': path, 'rows': len(frame), 'function': SPEC['function']})
if kind == 'frame':
    if isinstance(res, pd.Series):
        res = res.to_frame(name)
    if isinstance(res, dict):
        res = pd.DataFrame({k: np.atleast_1d(np.asarray(plain(v), dtype=object)) for k, v in res.items()})
    if isinstance(res, tuple) and len({np.size(a) for a in res}) == 1:   # (x, y, ...) arrays become columns
        res = pd.DataFrame({f'c{i}': np.ravel(a) for i, a in enumerate(res)})
    if not isinstance(res, pd.DataFrame) and np.ndim(res) == 1:
        res = pd.DataFrame({name: np.asarray(res)})
    frame = res if isinstance(res, pd.DataFrame) else pd.DataFrame(np.asarray(res))
    if SPEC.get('columns') and frame.shape[1] == len(SPEC['columns']):
        frame.columns = SPEC['columns']
    if SPEC.get('index_from'):      # e.g. the return periods the rows belong to
        idx = resolve(SPEC['index_from'])
        if idx is not MISSING and len(np.atleast_1d(idx)) == len(frame):
            frame.insert(0, SPEC['index_from'].split(':')[-1], np.atleast_1d(idx))
    path = out(f'{name}.csv')
    frame.to_csv(path, index=not isinstance(frame.index, pd.RangeIndex))
    complete({'output_file': path, 'rows': len(frame), 'function': SPEC['function']})
rec = plain(res)
if SPEC.get('fields'):
    def pick(o, path):
        for a in path.split('.'):
            o = o[int(a)] if isinstance(o, list) else o.get(a) if isinstance(o, dict) else None
        return o
    rec = {k: pick(rec, v) for k, v in SPEC['fields'].items()}
if not isinstance(rec, dict):
    rec = {name: rec}
path = out(f'{name}.json')
with open(path, 'w') as f:
    json.dump(rec, f, indent=1, default=str)
complete({**{k: v for k, v in rec.items() if isinstance(v, (int, float, str, bool)) or v is None}, 'output_file': path, 'function': SPEC['function']})
