# HydroClaw library script: urban.swmm.epa_swmm5 (capability urban.swmm.simulate).
# Runs the OWA/EPA SWMM 5 engine (swmm-toolkit) on a SWMM input file, then reads the report
# summaries and the binary output with swmm-api. Flows, volumes and masses are converted to
# m3 s-1, m3 and kg from the model's FLOW_UNITS and the units printed in the report headers.
import os
import re
import sys
import pandas as pd
from swmm.toolkit import solver
from swmm_api import read_rpt_file
from swmm_api.output_file import read_out_file

p = inputs()
inp = os.path.abspath(str(p.get('model') or ''))
if not os.path.isfile(inp):
    fail("input 'model' (a SWMM .inp file) is missing")
with open(inp, encoding='utf-8', errors='replace') as fh:
    m = re.search(r'^\s*FLOW_UNITS\s+(\w+)', fh.read(), re.M | re.I)
units = (m.group(1).upper() if m else 'CFS')
FLOW = {'CMS': 1.0, 'LPS': 1e-3, 'MLD': 1e3 / 86400, 'CFS': 0.028316846592, 'GPM': 6.30901964e-5, 'MGD': 0.0438126364}
if units not in FLOW:
    fail(f'unknown FLOW_UNITS {units} in {inp}')
q = FLOW[units]

rpt = os.path.abspath(out('swmm_report.rpt'))
binout = os.path.abspath(out('swmm_results.out'))
here = os.getcwd()
os.chdir(os.path.dirname(inp))   # external files named in the .inp are relative to its folder
# The engine prints its progress to the process's stdout, where the step's result line goes; send it to null.
sys.stdout.flush()
saved_fd = os.dup(1)
null_fd = os.open(os.devnull, os.O_WRONLY)
os.dup2(null_fd, 1)
try:
    solver.swmm_run(inp, rpt, binout)
    run_error = None
except Exception as e:
    run_error = f'{type(e).__name__}: {e}'
os.dup2(saved_fd, 1)
os.close(null_fd)
os.close(saved_fd)
os.chdir(here)
if run_error:
    fail(f'SWMM run failed: {run_error} (report: {rpt})')
rep = read_rpt_file(rpt)
errors = rep.get_errors() if hasattr(rep, 'get_errors') else None
if errors:
    fail(f'SWMM reported errors: {str(errors)[:600]}')


def volume_factor(col):
    c = col.lower().replace(' ', '')
    if '10^6ltr' in c or '10^6l' in c:
        return 1e3
    if '10^6gal' in c:
        return 3785.411784
    if '1000ft' in c:
        return 28.316846592
    if '1000m' in c:       # '1000 m3', printed with a superscript 3
        return 1e3
    if 'hectare-m' in c:
        return 1e4
    if 'm3' in c:
        return 1.0
    return None


def mass_factor(col):
    c = col.lower()
    if c.endswith('kg') or '_kg' in c or ' kg' in c:
        return 1.0
    if 'lbs' in c or c.endswith('lb'):
        return 0.45359237
    return None


def frame(part):
    try:
        d = getattr(rep, part)
    except Exception as e:
        fail(f'cannot read the {part} of {rpt}: {type(e).__name__}: {e}')
    if d is None or (isinstance(d, pd.DataFrame) and d.empty):
        return None
    d = d.copy()
    d.index = d.index.astype(str)
    d.index.name = 'site'
    return d


def write(d, name):
    path = out(name)
    d.to_csv(path)
    return path


results = {'flow_units': units, 'report': rpt, 'binary_output': binout}

# Node flooding summary: hours flooded, maximum rate, total flood volume.
fl = frame('node_flooding_summary')
rows = pd.DataFrame(index=pd.Index([], name='site'))
if fl is not None:
    rows = pd.DataFrame(index=fl.index)
    for c in fl.columns:
        lc = c.lower()
        if 'hours' in lc and 'flood' in lc:
            rows['flooding_duration'] = pd.to_numeric(fl[c], errors='coerce')
        elif 'volume' in lc and volume_factor(c):
            rows['flooding_volume'] = pd.to_numeric(fl[c], errors='coerce') * volume_factor(c)
        elif 'maximum' in lc and 'rate' in lc:
            rows['discharge'] = pd.to_numeric(fl[c], errors='coerce') * q
        elif 'ponded' in lc and 'depth' in lc:
            rows['max_ponded_depth'] = pd.to_numeric(fl[c], errors='coerce')
results['output_file'] = write(rows, 'node_flooding.csv')
results['flooded_nodes'] = int(len(rows))
results['total_flooding_volume_m3'] = float(rows['flooding_volume'].sum()) if 'flooding_volume' in rows else 0.0

# Outfall loading summary: flow frequency, mean and maximum flow, total volume, pollutant masses.
of = frame('outfall_loading_summary')
outfalls = []
if of is not None:
    of = of[~of.index.str.lower().str.startswith('system')]
    o = pd.DataFrame(index=of.index)
    for c in of.columns:
        lc = c.lower()
        v = pd.to_numeric(of[c], errors='coerce')
        if 'freq' in lc:
            o['flow_frequency_pct'] = v
        elif 'avg' in lc and 'flow' in lc:
            o['discharge_mean'] = v * q
        elif 'max' in lc and 'flow' in lc:
            o['discharge'] = v * q
        elif 'volume' in lc and volume_factor(c):
            o['volume_m3'] = v * volume_factor(c)
        elif mass_factor(c):
            o['constituent_mass_' + re.sub(r'[^A-Za-z0-9]+', '_', re.sub(r'(?i)[_ ]*(kg|lbs?)$', '', c)).strip('_').lower()] = v * mass_factor(c)
    results['outfalls'] = write(o, 'outfall_loading.csv')
    outfalls = list(o.index)

# Storage volume summary.
st = frame('storage_volume_summary')
if st is not None:
    s = pd.DataFrame(index=st.index)
    for c in st.columns:
        lc = c.lower()
        v = pd.to_numeric(st[c], errors='coerce')
        if 'max' in lc and 'volume' in lc and 'pcnt' not in lc and volume_factor(c):
            s['storage_volume'] = v * volume_factor(c)
        elif ('avg' in lc or 'average' in lc) and 'volume' in lc and 'pcnt' not in lc and volume_factor(c):
            s['storage_volume_mean'] = v * volume_factor(c)
        elif 'max' in lc and 'outflow' in lc:
            s['discharge'] = v * q
    results['storage'] = write(s, 'storage_volume.csv')

# Total inflow to the chosen nodes (default: the outfalls) from the binary output.
elements = p.get('elements') or outfalls
if isinstance(elements, str):
    elements = [x.strip() for x in elements.split(',') if x.strip()]
if elements:
    o = read_out_file(binout)
    known = set(o.labels['node']) if hasattr(o, 'labels') else None
    bad = [e for e in elements if known is not None and e not in known]
    if bad:
        fail(f'nodes not in the model output: {bad}')
    parts = []
    for e in elements:
        s = o.get_part('node', e, 'total_inflow', show_progress=False)
        parts.append(pd.DataFrame({'date': pd.DatetimeIndex(s.index).strftime('%Y-%m-%d %H:%M:%S'), 'site': e, 'discharge': s.to_numpy(dtype=float) * q}))
    o.close()
    series = pd.concat(parts, ignore_index=True)
    path = out('node_inflow.csv')
    series.to_csv(path, index=False)
    results['series'] = path
    results['series_rows'] = int(len(series))

# Continuity errors as printed in the report.
for part in ('runoff_quantity_continuity', 'flow_routing_continuity'):
    try:
        cont = getattr(rep, part)
    except Exception:
        cont = None
    if isinstance(cont, dict):
        hit = [k for k in cont if 'continuity error' in str(k).lower()]
        if hit:
            results[part + '_error_pct'] = float(cont[hit[0]])
complete(results)
