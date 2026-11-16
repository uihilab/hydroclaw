# HydroClaw library script: NextGen basin run (capability model.nextgen, method ngen.cfe_noahowp) and
# t-route channel routing (capability routing.channel, method route.troute) in the CIROH NextGen In A
# Box image (awiciroh/ciroh-ngen-image, pinned by digest in the library entry; about 4.7 GB).
#
# UNTESTED. Written from the NGIAB layout (CIROH-UA/NGIAB-CloudInfra) and the files the NGIAB data
# preprocessor writes (CIROH-UA/NGIAB_data_preprocess: config/<gpkg>, config/realization.json,
# config/cat_config/..., config/troute.yaml, forcings/forcings.nc); it has not run through the runner.
# On the first run check: the entry script arguments (/work auto <ranks>, as snow.snow17.ngen.py uses),
# the relative paths inside the realization, the t-route command (python3 -m nwm_routing), and the
# output names read below (outputs/ngen/nex-*_output.csv, outputs/ngen/cat-*.csv, outputs/troute/*.nc).
#
# Mode 'run'. Inputs: hydrofabric = subset GeoPackage (layers divides, flowpaths, nexus, network,
# divide-attributes, flowpath-attributes); realization = realization JSON (NOAH-OWP-Modular + CFE, or
# SNOW-17 + PET + CFE); forcing = per-catchment forcing NetCDF or the folder holding it; config_dir
# (optional) = folder with the per-catchment module configs the realization names. The realization's
# routing block is removed so t-route runs as its own step. Params: start, end (override the
# realization's time block), partitions (MPI ranks, 1), timeout_s (21600).
# Output: long CSV (date, site = nexus id, discharge m3 s-1) of every nexus; the catchment outputs as a
# second long CSV (date, site = catchment id, the last module's columns).
#
# Mode 'route'. Inputs: file = nexus CSV from mode 'run'; hydrofabric; routing = t-route YAML from the
# preprocessor. Params: site (USGS gauge; its flowpath is found in the hydrofabric network by hl_uri
# gages-<site>), timeout_s. Output: routed discharge at the gauge flowpath (date, discharge m3 s-1),
# and every flowpath as a long CSV.
import glob
import json
import shutil
import sqlite3
from pathlib import Path

import pandas as pd

IMAGE = __IMAGE__
MODE = __MODE__
p = inputs()

work = Path(out('ngen'))
for sub in ('config', 'forcings', 'outputs/ngen', 'outputs/troute'):
    (work / sub).mkdir(parents=True, exist_ok=True)


def need(key):
    v = p.get(key)
    if not v:
        raise SystemExit(f"input '{key}' is required in mode '{MODE}'")
    path = Path(str(v))
    if not path.exists():
        raise SystemExit(f"input '{key}' not found: {path}")
    return path


def copy_into(src, dest):
    if src.is_dir():
        shutil.copytree(src, dest, dirs_exist_ok=True)
    else:
        shutil.copy2(src, dest / src.name)


hf = need('hydrofabric')
shutil.copy2(hf, work / 'config' / hf.name)
timeout = int(p.get('timeout_s') or 21600)

if MODE == 'run':
    real = json.loads(need('realization').read_text(encoding='utf-8'))
    t = real.setdefault('time', {})
    for key, name in (('start', 'start_time'), ('end', 'end_time')):
        if p.get(key):
            t[name] = f"{pd.Timestamp(p[key]):%Y-%m-%d %H:%M:%S}"
    real.pop('routing', None)
    (work / 'config' / 'realization.json').write_text(json.dumps(real, indent=2), encoding='utf-8')
    copy_into(need('forcing'), work / 'forcings')
    if p.get('config_dir'):
        copy_into(Path(str(p['config_dir'])), work / 'config')
    ranks = int(p.get('partitions') or 1)
    run_container(IMAGE, ['/work', 'auto', str(ranks)], workdir=str(work), timeout=timeout)

    nex = sorted(glob.glob(str(work / 'outputs' / 'ngen' / 'nex-*_output.csv')))
    if not nex:
        raise SystemExit('ngen wrote no nexus outputs (outputs/ngen/nex-*_output.csv); read the container log')
    frames = []
    for f in nex:
        d = pd.read_csv(f, header=None, names=['step', 'date', 'discharge'], skipinitialspace=True)
        d['site'] = Path(f).name.split('_output')[0]
        frames.append(d[['date', 'site', 'discharge']])
    flows = pd.concat(frames, ignore_index=True)
    flow_path = out('ngen_nexus_discharge.csv')
    flows.to_csv(flow_path, index=False)

    cats = []
    for f in sorted(glob.glob(str(work / 'outputs' / 'ngen' / 'cat-*.csv'))):
        d = pd.read_csv(f)
        d = d.rename(columns={d.columns[0]: 'step'}) if d.columns[0].lower() not in ('time', 'date') else d
        tcol = next((c for c in d.columns if c.lower() in ('time', 'date')), None)
        if tcol:
            d = d.rename(columns={tcol: 'date'})
        d.insert(0, 'site', Path(f).stem)
        cats.append(d)
    cat_path = None
    if cats:
        cat_path = out('ngen_catchment_outputs.csv')
        pd.concat(cats, ignore_index=True).to_csv(cat_path, index=False)

    complete({'output_file': flow_path,
              'outputs': {'catchments': cat_path, 'ngen_dir': str(work)},
              'nexus_count': len(nex), 'start': str(flows['date'].min()), 'end': str(flows['date'].max()),
              'realization': str(work / 'config' / 'realization.json'),
              'function': 'ngen (ngen-parallel) in awiciroh/ciroh-ngen-image', 'tested': False})

else:
    shutil.copy2(need('routing'), work / 'config' / 'troute.yaml')
    flows = pd.read_csv(need('file'))
    for nexus, d in flows.groupby('site'):
        d = d.reset_index(drop=True)
        pd.DataFrame({'step': d.index, 'date': d['date'], 'discharge': d['discharge']}).to_csv(
            work / 'outputs' / 'ngen' / f'{nexus}_output.csv', header=False, index=False)
    run_container(IMAGE, ['-lc', 'cd /work && python3 -m nwm_routing -V4 -f config/troute.yaml'],
                  workdir=str(work), timeout=timeout, entrypoint='bash')

    import xarray as xr
    ncs = sorted(glob.glob(str(work / 'outputs' / 'troute' / '*.nc')))
    if not ncs:
        raise SystemExit('t-route wrote no NetCDF output (outputs/troute/*.nc); read the container log')
    ds = xr.open_mfdataset(ncs, combine='by_coords')
    var = 'flow' if 'flow' in ds else next(v for v in ds.data_vars if 'flow' in v.lower())
    routed = ds[var].to_dataframe().reset_index()
    fid = next(c for c in routed.columns if c in ('feature_id', 'id', 'link'))
    tcol = next(c for c in routed.columns if c in ('time', 'date'))
    routed = routed.rename(columns={fid: 'site', tcol: 'date', var: 'discharge'})[['date', 'site', 'discharge']]
    all_path = out('troute_flowpaths.csv')
    routed.to_csv(all_path, index=False)

    gauge_path, flowpath = None, None
    if p.get('site'):
        con = sqlite3.connect(str(hf))
        try:
            row = con.execute('select id from network where hl_uri = ? limit 1', (f"gages-{p['site']}",)).fetchone()
        finally:
            con.close()
        if not row:
            raise SystemExit(f"gauge {p['site']} is not on the hydrofabric network (hl_uri gages-{p['site']})")
        flowpath = row[0]
        key = int(str(flowpath).split('-')[-1])
        g = routed[routed['site'].astype(str).str.split('-').str[-1].astype(int) == key]
        gauge_path = out('troute_gauge_discharge.csv')
        g[['date', 'discharge']].to_csv(gauge_path, index=False)

    complete({'output_file': gauge_path or all_path, 'outputs': {'flowpaths': all_path},
              'gauge_flowpath': flowpath, 'function': 't-route (nwm_routing) in awiciroh/ciroh-ngen-image',
              'tested': False})
