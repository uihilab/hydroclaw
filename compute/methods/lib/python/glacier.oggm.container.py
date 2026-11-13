# HydroClaw library script: OGGM (Maussion et al. 2019) in its published image (ghcr.io/oggm/oggm,
# pinned by digest in the library entry). OGGM runs on Linux and macOS only, so on Windows it runs here.
# MODE (set per library entry):
#   mb      glacier_mb.oggm: OGGM pre-processed glacier directories (v1.6, 2025.6 release, elevation-band
#           flowlines, W5E5 climate, level 3); recalibrate the monthly temperature-index model to the
#           Hugonnet et al. (2021) 2000-2020 geodetic rate with OGGM's informed three-step scheme
#           (precipitation factor from winter precipitation, then melt factor, then temperature bias
#           from the per-glacier prior file of the same release); annual specific mass balance and
#           equilibrium-line altitude on the fixed geometry (fixed_geometry_mass_balance, compute_ela);
#           WGMS glaciological balances, where OGGM holds them for the glacier, are written beside.
#   runoff  glacier_runoff.oggm: level-5 directories (dynamic spinup to the RGI date); run_with_hydro
#           over run_from_climate_data, historical (W5E5) from start_year (2000) to 2020 and, when
#           scenario is given, ISIMIP3b GCM climate from 2020 to end_year (2100); annual volume, area
#           and runoff (melt on and off the glacier plus liquid precipitation on and off the glacier,
#           over the area glacierized at the start, ref_area_from_y0).
# The container needs the network: OGGM downloads its own pre-processed glacier directories, the
# geodetic and temperature-bias tables and, for projections, the GCM data from its server
# (cluster.klima.uni-bremen.de). Nothing is read from the step's inputs except the outline ids.
# Inputs: rgi_ids (RGI 6.0 ids) as a parameter, or outlines = GeoJSON/CSV with an RGIId (rgi_id) column.
# Outputs start with date = 30 September of OGGM's hydrological year (October-September in the
# Northern Hemisphere), then year. Params: years ([2000, 2019], mb), start_year (2000) and end_year (2100, runoff), scenario (ssp126,
# ssp370, ssp585; runoff), gcm (mri-esm2-0_r1i1p1f1), border (80).
import json
from pathlib import Path

import pandas as pd

IMAGE = __IMAGE__
MODE = __MODE__
p = inputs()

ids = p.get('rgi_ids')
if isinstance(ids, str):
    ids = [s.strip() for s in ids.split(',') if s.strip()]
if not ids and p.get('outlines'):
    src = str(p['outlines'])
    if src.lower().endswith('.csv'):
        tab = pd.read_csv(src)
    else:
        feats = json.load(open(src, encoding='utf8')).get('features', [])
        tab = pd.DataFrame([f.get('properties', {}) for f in feats])
    col = next((c for c in tab.columns if c.lower() in ('rgiid', 'rgi_id')), None)
    if col is None:
        fail(f"the outlines carry no RGIId column (columns: {', '.join(map(str, tab.columns))})")
    ids = [str(x) for x in tab[col].dropna().unique()]
if not ids:
    fail('give rgi_ids (RGI 6.0, e.g. RGI60-11.00897) or outlines with an RGIId column')
if any(not str(i).startswith('RGI60-') for i in ids):
    fail('OGGM pre-processed directories (2025.6) are keyed to RGI 6.0 ids (RGI60-RR.NNNNN)')
if len(ids) > 50:
    fail(f'{len(ids)} glaciers requested; run at most 50 per step')

work = Path(out('oggm')).resolve()
work.mkdir(parents=True, exist_ok=True)
years = p.get('years') or [2000, 2019]
args = {'mode': MODE, 'rgi_ids': ids, 'border': int(p.get('border') or 80), 'ys': int(years[0]), 'ye': int(years[-1]),
        'start_year': int(p.get('start_year') or 2000), 'end_year': int(p.get('end_year') or 2100),
        'scenario': p.get('scenario'), 'gcm': p.get('gcm') or 'mri-esm2-0_r1i1p1f1'}
(work / 'args.json').write_text(json.dumps(args), encoding='utf-8')

STEP = r'''
import json
import numpy as np
import pandas as pd
import oggm
from oggm import cfg, utils, workflow, tasks, DEFAULT_BASE_URL

a = json.load(open('/work/args.json'))
cfg.initialize(logging_level='WARNING')
cfg.PARAMS['use_multiprocessing'] = False
TEMP_BIAS = 'https://cluster.klima.uni-bremen.de/~oggm/ref_mb_params/oggm_v1.6/w5e5_rgi6_perglacier_temp_bias_v2025.6.2.csv'
res = {'oggm_version': oggm.__version__, 'prepro_base_url': DEFAULT_BASE_URL, 'glaciers': {}}
if a['mode'] == 'mb':
    cfg.PATHS['working_dir'] = '/work/wd_l3'
    gdirs = workflow.init_glacier_directories(a['rgi_ids'], from_prepro_level=3, prepro_border=a['border'], prepro_base_url=DEFAULT_BASE_URL)
    geo = utils.get_geodetic_mb_dataframe()
    rows, wgms = [], []
    for g in gdirs:
        before = g.read_json('mb_calib')
        g.settings['prcp_fac'] = None   # the informed three-step scheme decides it from winter precipitation
        tasks.mb_calibration_from_geodetic_mb(g, overwrite_gdir=True, informed_threestep=True, temp_bias_file_path=TEMP_BIAS)
        after = g.read_json('mb_calib')
        mb = tasks.fixed_geometry_mass_balance(g, ys=a['ys'], ye=a['ye'])
        ela = tasks.compute_ela(g, ys=a['ys'], ye=a['ye'])
        for y in mb.index:
            rows.append({'date': f'{int(y)}-09-30', 'rgi_id': g.rgi_id, 'year': int(y), 'glacier_mass_balance_mm': float(mb[y]), 'equilibrium_line_altitude_m': float(ela.get(y, np.nan))})
        ref = geo.loc[[g.rgi_id]]
        ref = ref[ref.period == '2000-01-01_2020-01-01']
        geod = float(ref.dmdtda.iloc[0]) * 1000 if len(ref) else None
        sel = mb.loc[2000:2019]
        rec = {'name': g.name, 'area_km2': float(g.rgi_area_km2),
               'calibration': {k: after.get(k) for k in ('melt_f', 'prcp_fac', 'temp_bias', 'reference_mb', 'reference_period', 'baseline_climate_source')},
               'calibration_prepro': {k: before.get(k) for k in ('melt_f', 'prcp_fac', 'temp_bias')},
               'geodetic_2000_2019_mm': geod, 'model_2000_2019_mm': float(sel.mean()) if len(sel) == 20 else None}
        try:
            w = g.get_ref_mb_data()
            w = w[['ANNUAL_BALANCE']].dropna()
            for y, v in w.ANNUAL_BALANCE.items():
                wgms.append({'rgi_id': g.rgi_id, 'year': int(y), 'wgms_annual_balance_mm': float(v)})
            both = pd.concat([mb.rename('m'), w.ANNUAL_BALANCE.rename('o')], axis=1).dropna()
            if len(both) >= 5:
                rec['wgms_comparison'] = {'years': f'{both.index.min()}-{both.index.max()}', 'n': int(len(both)),
                                          'mean_model_mm': float(both.m.mean()), 'mean_wgms_mm': float(both.o.mean()),
                                          'r': float(np.corrcoef(both.m, both.o)[0, 1]),
                                          'rmse_mm': float(np.sqrt(((both.m - both.o) ** 2).mean()))}
        except Exception as e:
            rec['wgms_comparison'] = f'none: {type(e).__name__}'
        res['glaciers'][g.rgi_id] = rec
    pd.DataFrame(rows).to_csv('/work/mass_balance.csv', index=False)
    if wgms:
        pd.DataFrame(wgms).to_csv('/work/wgms_mass_balance.csv', index=False)
else:
    cfg.PATHS['working_dir'] = '/work/wd_l5'
    cfg.PARAMS['store_model_geometry'] = True
    gdirs = workflow.init_glacier_directories(a['rgi_ids'], from_prepro_level=5, prepro_border=a['border'], prepro_base_url=DEFAULT_BASE_URL)
    runs = [('historical', {'init_model_filesuffix': '_spinup_historical', 'init_model_yr': a['start_year'], 'ys': a['start_year'], 'ye': 2020})]
    if a.get('scenario'):
        from oggm.shop import gcm_climate
        suf = f"_{a['gcm']}_{a['scenario']}"
        for g in gdirs:
            gcm_climate.process_monthly_isimip_data(g, ssp=a['scenario'], member=a['gcm'], output_filesuffix=suf)
        # ISIMIP3b is bias-adjusted to W5E5, the calibration climate, and OGGM applies no further correction;
        # the mass-balance model reads the GCM file with the W5E5 calibration (check_calib_params off for that reason)
        runs.append((a['scenario'], {'gcm_suffix': suf, 'init_model_filesuffix': '_spinup_historical',
                                     'ref_geometry_filesuffix': '_spinup_historical', 'ys': 2020, 'ye': a['end_year']}))
    frames = []
    rv = ['melt_off_glacier', 'melt_on_glacier', 'liq_prcp_off_glacier', 'liq_prcp_on_glacier']
    from oggm.core.massbalance import MultipleFlowlineMassBalance, MonthlyTIModel
    for name, kw in runs:
        suf = kw.pop('gcm_suffix', None)
        for g in gdirs:
            extra = {}
            if suf:
                extra['mb_model'] = MultipleFlowlineMassBalance(g, mb_model_class=MonthlyTIModel, filename='gcm_data',
                                                                input_filesuffix=suf, check_calib_params=False)
            tasks.run_with_hydro(g, run_task=tasks.run_from_climate_data, ref_area_from_y0=True, store_monthly_hydro=False,
                                 output_filesuffix=f'_hydro_{name}', **kw, **extra)
        ds = utils.compile_run_output(gdirs, input_filesuffix=f'_hydro_{name}')
        for rid in ds.rgi_id.values:
            d = ds.sel(rgi_id=rid)
            runoff = sum(d[v] for v in rv)
            f = pd.DataFrame({'date': [f'{int(t)}-09-30' for t in d.time.values], 'year': d.time.values.astype(int), 'glacier_volume_km3': d.volume.values / 1e9, 'glacier_area_km2': d.area.values / 1e6,
                              'glacier_runoff_m3': runoff.values / 1000.0})
            f['rgi_id'], f['run'] = str(rid), name
            frames.append(f)
    out = pd.concat(frames)
    # the last year of each run carries no annual fluxes (OGGM writes the state at the start of year ye)
    out.loc[out.glacier_runoff_m3 == 0, 'glacier_runoff_m3'] = np.nan
    out.to_csv('/work/glacier_runoff.csv', index=False)
    for rid, g in out.groupby('rgi_id'):
        h = g[g.run == 'historical'].dropna(subset=['glacier_runoff_m3'])
        rec = {'historical_mean_runoff_m3': float(h.glacier_runoff_m3.mean()) if len(h) else None,
               'volume_start_km3': float(g.glacier_volume_km3.iloc[0]), 'volume_end_km3': float(g.glacier_volume_km3.iloc[-1])}
        pr = g[g.run != 'historical'].dropna(subset=['glacier_runoff_m3'])
        if len(pr) > 11:
            sm = pr.set_index('year').glacier_runoff_m3.rolling(11, center=True).mean()
            rec['peak_water_year'] = int(sm.idxmax())
        res['glaciers'][str(rid)] = rec
json.dump(res, open('/work/summary.json', 'w'), indent=1, default=str)
'''
(work / 'oggm_step.py').write_text(STEP, encoding='utf-8')
run_container(IMAGE, ['python', '/work/oggm_step.py'], workdir=str(work), network=True, timeout=3600)
summary_path = work / 'summary.json'
if not summary_path.exists():
    log = (work / 'container.log').read_text(encoding='utf-8', errors='replace') if (work / 'container.log').exists() else ''
    fail(f'OGGM wrote no summary; container log tail: {log[-1500:]}')
summary = json.loads(summary_path.read_text(encoding='utf-8'))
if MODE == 'mb':
    main = out('glacier_mass_balance.csv')
    pd.read_csv(work / 'mass_balance.csv').to_csv(main, index=False)
    outputs = {'ela': main}
    if (work / 'wgms_mass_balance.csv').exists():
        outputs['wgms'] = str(work / 'wgms_mass_balance.csv')
else:
    main = out('glacier_runoff.csv')
    pd.read_csv(work / 'glacier_runoff.csv').to_csv(main, index=False)
    outputs = {'geometry': main}
complete({'output_file': main, 'outputs': outputs, 'mode': MODE, 'rgi_ids': ids, 'oggm': summary,
          'network': 'on: OGGM downloads its pre-processed directories and reference data'})
