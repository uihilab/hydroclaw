# Geodetic glacier mass balance per glacier from Hugonnet et al. (2021), RGI 6.0 ids, as distributed for
# OGGM (cluster.klima.uni-bremen.de/~oggm/geodetic_ref_mb): the worldwide per-glacier table of rates for
# 2000-01-01_2020-01-01 (the 20 hydrological years 2000-2019) and its two decades, gap-filled by OGGM with
# regional means where a glacier had too little coverage (perc_area_meas tells how much was measured).
# The 3.9 MB parquet is downloaded once per machine (size checked with HEAD first) and cached.
# dmdtda is m w.e. per year over the glacier area; it is given here in mm w.e. per year with its 1-sigma error.
# Inputs: rgi_ids (list or comma list) and/or outlines (GeoJSON or CSV with RGIId / rgi_id).
# Params: source (hugonnet2021), period ('2000-01-01_2020-01-01' default; 'all' for the decades too).
import json
import os
from pathlib import Path

import numpy as np
import pandas as pd
import requests
from hydroclaw import inputs, out, complete, fail

URL = 'https://cluster.klima.uni-bremen.de/~oggm/geodetic_ref_mb/hugonnet_2021_ds_rgi60_pergla_rates_10_20_worldwide_filled.parquet'
MAX_BYTES = 50e6
p = inputs()
src = str(p.get('source') or 'hugonnet2021').lower()
if src not in ('hugonnet2021', 'hugonnet', 'hugonnet_2021'):
    fail(f"source '{p.get('source')}' is not available in this method; it reads Hugonnet et al. (2021) (source: hugonnet2021)")
ids = p.get('rgi_ids') or []
if isinstance(ids, str):
    ids = [s.strip() for s in ids.split(',') if s.strip()]
ol = p.get('outlines')
if ol:
    if str(ol).lower().endswith(('.geojson', '.json')):
        feats = json.load(open(ol, encoding='utf-8')).get('features', [])
        props = pd.DataFrame([f.get('properties', {}) for f in feats])
    else:
        props = pd.read_csv(ol)
    col = next((c for c in props.columns if c.lower() in ('rgiid', 'rgi_id')), None)
    if col is None:
        fail(f'the outlines have no RGIId or rgi_id attribute (attributes: {", ".join(map(str, props.columns))})')
    ids = list(ids) + props[col].astype(str).tolist()
ids = sorted(set(ids))
if not ids:
    fail('give rgi_ids or outlines with RGI ids')
bad = [i for i in ids if not i.startswith('RGI60-')]
if bad:
    fail(f'Hugonnet et al. (2021) is indexed by RGI 6.0 ids (RGI60-rr.nnnnn); not RGI 6.0: {", ".join(bad[:5])}')
cache = Path(os.environ.get('HYDROCLAW_CACHE') or Path.home() / '.cache' / 'hydroclaw') / Path(URL).name
if not cache.exists():
    h = requests.head(URL, timeout=60, allow_redirects=True)
    h.raise_for_status()
    size = float(h.headers.get('Content-Length') or 0)
    if size > MAX_BYTES:
        fail(f'{URL} is {size / 1e6:.0f} MB, above the {MAX_BYTES / 1e6:.0f} MB limit of this fetch; the distribution changed')
    r = requests.get(URL, timeout=600)
    r.raise_for_status()
    cache.parent.mkdir(parents=True, exist_ok=True)
    tmp = cache.with_suffix('.part')
    tmp.write_bytes(r.content)
    tmp.replace(cache)
    downloaded = len(r.content)
else:
    downloaded = 0
d = pd.read_parquet(cache)
if 'rgiid' not in d.columns:
    d = d.reset_index()
need = {'rgiid', 'period', 'area', 'dmdtda', 'err_dmdtda'}
if not need <= set(d.columns):
    fail(f'the Hugonnet table lacks {sorted(need - set(d.columns))}; the distribution changed')
per = str(p.get('period') or '2000-01-01_2020-01-01')
sel = d[d.rgiid.isin(ids)]
if per != 'all':
    sel = sel[sel.period == per]
missing = sorted(set(ids) - set(sel.rgiid))
if sel.empty:
    fail(f'none of the {len(ids)} RGI ids is in the Hugonnet et al. (2021) table for period {per}')
keep = [c for c in ('reg', 'perc_area_meas', 'perc_area_res', 'valid_obs', 'is_cor') if c in sel.columns]
res = pd.DataFrame({'rgi_id': sel.rgiid, 'period': sel.period, 'start_year': sel.period.str[:4].astype(int),
                    'end_year': sel.period.str[11:15].astype(int) - 1, 'area_km2': sel.area / 1e6,
                    'mass_balance_mm_we_per_yr': sel.dmdtda * 1000.0, 'mass_balance_err_mm_we_per_yr': sel.err_dmdtda * 1000.0,
                    **{c: sel[c] for c in keep}}).sort_values(['rgi_id', 'period']).reset_index(drop=True)
path = out('geodetic_mass_balance.csv')
res.round(4).to_csv(path, index=False)
main = res[res.period == '2000-01-01_2020-01-01']
agg = None
if len(main):
    w = main.area_km2 / main.area_km2.sum()
    agg = {'area_km2': round(float(main.area_km2.sum()), 4), 'mass_balance_mm_we_per_yr': round(float((w * main.mass_balance_mm_we_per_yr).sum()), 1),
           'err_mm_we_per_yr_if_independent': round(float(np.sqrt(((w * main.mass_balance_err_mm_we_per_yr) ** 2).sum())), 1),
           'err_mm_we_per_yr_if_fully_correlated': round(float((w * main.mass_balance_err_mm_we_per_yr).sum()), 1)}
complete({'output_file': str(path), 'glaciers': int(res.rgi_id.nunique()), 'missing_ids': missing, 'period': per,
          'area_weighted_2000_2019': agg, 'units': 'mm w.e. per year', 'source': URL, 'reference': 'Hugonnet et al. (2021), Nature 592, 726-731',
          'downloaded_bytes': downloaded, 'cache': str(cache)})
