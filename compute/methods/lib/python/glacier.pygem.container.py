# HydroClaw library script: PyGEM (Rounce et al. 2020, 2023) in its published image
# (ghcr.io/pygem-community/pygem, pinned by digest in the library entry; about 16 GB with its data).
# Mode 'calibrate' (capability glacier.mass_balance, method glacier_mb.pygem): Bayesian (MCMC)
# calibration of the precipitation factor, temperature bias and degree-day factor of snow per glacier
# against the Hugonnet et al. (2021) geodetic mass balance. Mode 'simulate' (capability glacier.runoff,
# method glacier_runoff.pygem): glacier evolution and runoff for one GCM and scenario with the
# calibrated parameter ensemble.
#
# UNTESTED. Written from the PyGEM documentation (pygem.readthedocs.io: command-line tools initialize,
# run_calibration and run_simulation; ~/PyGEM/config.yaml; outputs under ~/PyGEM/Output). It has not
# run through the runner. On the first run check the flag names below against the installed PyGEM,
# whether the image ships the sample data or 'initialize' must download it (network on), and the
# output paths and variable names read at the end.
#
# Inputs: rgi_ids (RGI 6.0 ids, e.g. RGI60-15.03733) or outlines (GeoJSON with an RGIId column).
# Params, calibrate: option_calibration (MCMC; emulator, HH2015, HH2015mod), ncores (1).
# Params, simulate: gcm (CMIP6 model name as PyGEM spells it, e.g. GFDL-ESM4), scenario (ssp126, ssp245,
# ssp370, ssp585), option_calibration (MCMC), nsims (parameter sets drawn from the posterior, 50),
# calibration (folder of the calibrate step: its PyGEM/Output/calibration is reused), climate
# (optional folder of CMIP6 NetCDF files copied into PyGEM's climate data folder), end_year (2100).
# HOME is set to /work so PyGEM's root (~/PyGEM) lives in the step folder.
import glob
import json
import shutil
from pathlib import Path

import pandas as pd

IMAGE = __IMAGE__
MODE = __MODE__
p = inputs()

ids = p.get('rgi_ids')
if isinstance(ids, str):
    ids = [s.strip() for s in ids.split(',') if s.strip()]
if not ids and p.get('outlines'):
    import geopandas as gpd
    g = gpd.read_file(str(p['outlines']))
    col = next((c for c in g.columns if c.lower() == 'rgiid'), None)
    if not col:
        raise SystemExit('outlines have no RGIId column')
    ids = sorted(g[col].astype(str).unique())
if not ids:
    raise SystemExit('no glaciers: give rgi_ids or outlines with an RGIId column')
glacnos = [i.split('-')[-1] for i in ids]
if any(not i.startswith('RGI60-') for i in ids):
    raise SystemExit('PyGEM uses RGI 6.0 ids (RGI60-RR.NNNNN)')

work = Path(out('pygem'))
work.mkdir(parents=True, exist_ok=True)
env = {'HOME': '/work'}
opt = p.get('option_calibration') or 'MCMC'
glac_arg = ' '.join(glacnos)
timeout = int(p.get('timeout_s') or 6 * 3600)

if p.get('calibration'):
    src = Path(str(p['calibration']))
    cal = src if src.name == 'calibration' else src / 'PyGEM' / 'Output' / 'calibration'
    if cal.exists():
        shutil.copytree(cal, work / 'PyGEM' / 'Output' / 'calibration', dirs_exist_ok=True)
if p.get('climate'):
    shutil.copytree(Path(str(p['climate'])), work / 'PyGEM' / 'climate_data' / 'cmip6', dirs_exist_ok=True)

if MODE == 'calibrate':
    cmd = f"initialize >/dev/null 2>&1 || true; run_calibration -rgi_glac_number {glac_arg} -option_calibration {opt} -ncores {int(p.get('ncores') or 1)}"
    run_container(IMAGE, ['-lc', cmd], workdir=str(work), network=True, env=env, timeout=timeout, entrypoint='bash')
    rows = []
    for f in glob.glob(str(work / 'PyGEM' / 'Output' / 'calibration' / '**' / '*-modelprms_dict.json'), recursive=True):
        d = json.loads(Path(f).read_text(encoding='utf-8')).get(opt, {})
        glac = Path(f).name.split('-modelprms')[0]
        for name in ('kp', 'tbias', 'ddfsnow'):
            vals = pd.Series([v for chain in (d.get(name) or {}).values() for v in chain] if isinstance(d.get(name), dict) else (d.get(name) or []), dtype=float)
            if len(vals):
                rows.append({'glacier': glac, 'parameter': name, 'n': len(vals), 'mean': vals.mean(),
                             'q05': vals.quantile(0.05), 'q50': vals.median(), 'q95': vals.quantile(0.95)})
        mb = d.get('mb_mwea')
        if mb:
            vals = pd.Series([v for chain in mb.values() for v in chain] if isinstance(mb, dict) else mb, dtype=float)
            rows.append({'glacier': glac, 'parameter': 'mb_mwea', 'n': len(vals), 'mean': vals.mean(),
                         'q05': vals.quantile(0.05), 'q50': vals.median(), 'q95': vals.quantile(0.95)})
    if not rows:
        raise SystemExit('PyGEM wrote no calibration files (Output/calibration/*-modelprms_dict.json); read the container log')
    table = pd.DataFrame(rows)
    path = out('pygem_posterior.csv')
    table.to_csv(path, index=False)
    complete({'output_file': path, 'outputs': {'parameters': str(work)}, 'glaciers': len(glacnos),
              'option_calibration': opt, 'function': 'run_calibration (PyGEM)', 'tested': False})

else:
    gcm, scenario = p.get('gcm'), p.get('scenario')
    if not gcm or not scenario:
        raise SystemExit('simulate needs gcm and scenario')
    cmd = (f"run_simulation -rgi_glac_number {glac_arg} -gcm_name {gcm} -scenario {scenario} "
           f"-option_calibration {opt} -nsims {int(p.get('nsims') or 50)}")
    run_container(IMAGE, ['-lc', cmd], workdir=str(work), network=True, env=env, timeout=timeout, entrypoint='bash')
    ncs = glob.glob(str(work / 'PyGEM' / 'Output' / 'simulations' / '**' / '*.nc'), recursive=True)
    if not ncs:
        raise SystemExit('PyGEM wrote no simulation NetCDF (Output/simulations); read the container log')
    import xarray as xr
    annual = []
    for f in ncs:
        ds = xr.open_dataset(f)
        frame = {}
        for name, col in (('glac_mass_annual', 'glacier_mass_kg'), ('glac_area_annual', 'glacier_area'),
                          ('glac_runoff_monthly', 'glacier_runoff_m3')):
            if name not in ds:
                continue
            da = ds[name]
            dims = [d for d in da.dims if d not in ('year', 'time')]
            s = da.sum(dim=dims).to_series()
            if name.endswith('monthly'):
                s.index = pd.to_datetime(s.index)
                s = s.groupby(s.index.year).sum()
            frame[col] = s
        if frame:
            annual.append(pd.DataFrame(frame))
    res = sum(annual[1:], annual[0]) if len(annual) > 1 else annual[0]
    res.index.name = 'year'
    if 'glacier_mass_kg' in res:
        res['glacier_volume'] = res['glacier_mass_kg'] / 900.0 / 1e9
    path = out(f'pygem_{gcm}_{scenario}.csv')
    res.reset_index().to_csv(path, index=False)
    complete({'output_file': path, 'outputs': {'geometry': path, 'pygem_dir': str(work)}, 'gcm': gcm,
              'scenario': scenario, 'glaciers': len(glacnos), 'function': 'run_simulation (PyGEM)', 'tested': False})
