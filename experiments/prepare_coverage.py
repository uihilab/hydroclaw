"""
Method-coverage fixtures: for a sample of methods in the method graph
(compute/graph), the input data and independent reference values. Each fixture
becomes one benchmark task (server/experiments/runner.js, coverageTasks): the
prompt names the method, never a package.

  python experiments/prepare_coverage.py --coverage <dir> --references <dir> [--rscript <path>] [--only group,group]

  <coverage>/<method id>/case.json and input files      what the agent reads
  <references>/coverage/<method id>/expected.csv        what the run is scored against

Reference values, by kind (case.json "source_kind"):
  published                 printed in the reference publication or released as an agency product
  check_values              TEOS-10 check values (computed with the MATLAB reference implementation)
  reference_implementation  computed here with the package the graph names for the method
                            (experiments/coverage_reference.R, HydroClaw's private R library), on agency data
Agency data are fetched with HydroClaw's own skills where one exists (hydro-fetch-usgs).
"""
import argparse
import csv
import io
import json
import math
import os
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from prepare_benchmark import get, climdiv_file, parse_climdiv  # noqa: E402

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent
USGS_SKILL = REPO / 'compute' / 'skills' / 'hydro-fetch-usgs' / 'run.py'
GSW_CV = 'https://raw.githubusercontent.com/TEOS-10/GSW-Python/main/gsw/tests/gsw_cv_v3_0.npz'
COOPS = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter'
COOPS_MD = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{}/{}.json?units=metric'
NDBC = 'https://www.ndbc.noaa.gov/view_text_file.php?filename={}&dir=data/historical/{}/'
CPC = 'https://www.cpc.ncep.noaa.gov/data/indices/'
NLDI_BASIN = 'https://api.water.usgs.gov/nldi/linked-data/nwissite/USGS-{}/basin?f=json'
USGS_SITE = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections/monitoring-locations/items/USGS-{}?f=json'
DEM = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?'

TIDE_STATION = '9414290'                        # San Francisco, CA
TREND_STATIONS = ['8518750', '9414290', '8724580']  # The Battery NY, San Francisco, Key West
TREND_YEARS = (1925, 2024)
NTDE = (1983, 2001)
WAVE_BUOY, WAVE_YEAR, WAVE_MONTH = '46042', 2022, 1
FLOW_SITE, FLOW_START, FLOW_END = '01646500', '1930-10-01', '2023-09-30'
CLIMDIV_DIV, CLIMDIV_LAT, CLIMDIV_YEARS = '1609', 30.0, (1951, 2020)
DEM_SITES = ['01589330', '01591400']


class Ctx:
    def __init__(self, cov, refs, rscript):
        self.cov, self.refs, self.rscript = cov, refs / 'coverage', rscript
        self.work = self.refs / '_work'
        self.work.mkdir(parents=True, exist_ok=True)


def write_csv(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def case(ctx, mid, *, inputs, keys, columns, source, kind, expected=None, params=None, tolerance=None, exact=None, notes=None):
    """inputs: {file name: (header, rows) | bytes | str}; expected: (header, rows), or None when R writes it."""
    d = ctx.cov / mid
    d.mkdir(parents=True, exist_ok=True)
    for name, content in inputs.items():
        if isinstance(content, tuple):
            write_csv(d / name, *content)
        elif isinstance(content, bytes):
            (d / name).write_bytes(content)
        else:
            (d / name).write_text(content)
    if expected:
        write_csv(ctx.refs / mid / 'expected.csv', *expected)
    spec = {'method': mid, 'params': params or {}, 'keys': keys, 'columns': columns, 'source': source, 'source_kind': kind}
    for k, v in (('tolerance', tolerance), ('exact', exact), ('notes', notes)):
        if v:
            spec[k] = v
    (d / 'case.json').write_text(json.dumps(spec, indent=1) + '\n')


def rscript(ctx, *args):
    if not ctx.rscript:
        raise RuntimeError('R is not available (Rscript not found)')
    r = subprocess.run([ctx.rscript, str(ROOT / 'coverage_reference.R'), *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f'R: {(r.stderr or r.stdout)[-800:]}')


def usgs(product, site, out, start=None, end=None):
    """Fetch through HydroClaw's hydro-fetch-usgs skill; returns the CSV path."""
    env = {**os.environ, 'SKILL_PARAM_SITE': site, 'SKILL_PARAM_PRODUCT': product, 'SKILL_PARAM_OUTPUT_DIR': str(out)}
    if start:
        env.update(SKILL_PARAM_START=start, SKILL_PARAM_END=end)
    r = subprocess.run([sys.executable, str(USGS_SKILL)], env=env, capture_output=True, text=True)
    last = json.loads((r.stdout.strip().splitlines() or ['{}'])[-1])
    if last.get('type') != 'complete':
        raise RuntimeError(f'hydro-fetch-usgs {site} {product}: {last.get("message") or r.stderr[-300:]}')
    return out / f'usgs_{site}_{product}.csv'


def coops(product, begin, end, datum='MSL', station=TIDE_STATION, **extra):
    q = {'product': product, 'station': station, 'begin_date': begin, 'end_date': end, 'datum': datum,
         'units': 'metric', 'time_zone': 'gmt', 'format': 'csv', 'application': 'HydroClaw', **extra}
    rows = list(csv.reader(io.StringIO(get(f'{COOPS}?{urllib.parse.urlencode(q)}').decode())))
    if not rows or 'Error' in ','.join(rows[0]):
        raise RuntimeError(f'CO-OPS {product} {begin}: {rows[:2]}')
    head = [h.strip() for h in rows[0]]
    return [dict(zip(head, (c.strip() for c in r))) for r in rows[1:] if r]


# ── TEOS-10 (check values) ──────────────────────────────────────────────────
def teos10(ctx):
    import numpy as np
    cvf = ctx.work / 'gsw_cv_v3_0.npz'
    cvf.write_bytes(get(GSW_CV))
    cv = np.load(cvf, allow_pickle=False)
    lat, lon = cv['lat_chck_cast'], cv['long_chck_cast']
    src = 'TEOS-10 GSW check values (gsw_cv_v3_0, computed with the GSW MATLAB reference implementation; IOC et al. 2010)'
    cells = [(c, j) for c in range(3) for j in range(45) if np.isfinite(cv['SP_chck_cast'][j, c])]

    def run(mid, cols, vals, out, key, tol, notes, extra_keys=()):
        rows_in = [[c + 1, j + 1, *[f'{v[j, c]:.15g}' if getattr(v, 'ndim', 0) == 2 else f'{v[c]:.15g}' for v in vals]] for c, j in cells]
        rows_out = [[c + 1, j + 1, f'{out[j, c]:.15g}'] for c, j in cells if np.isfinite(out[j, c])]
        case(ctx, mid, inputs={'input.csv': (['cast', 'level', *cols], rows_in)}, keys=['cast', 'level'],
             columns=['cast', 'level', key], expected=(['cast', 'level', key], rows_out), source=src, kind='check_values',
             tolerance={key: tol}, notes=notes)

    sp_t = [cv['SP_chck_cast'], cv['t_chck_cast'], cv['p_chck_cast'], lat, lon]
    sa_ct = [cv['SA_chck_cast'], cv['CT_chck_cast'], cv['p_chck_cast']]
    small = lambda name: {'rel': 1e-7, 'abs': float(cv[name + '_ca']) * 100}  # noqa: E731
    run('pressure.teos10', ['z_m', 'lat'], [cv['z_from_p'], lat], cv['p_from_z'], 'p_dbar', small('p_from_z'),
        'Height z is negative below the sea surface.')
    run('absolute_salinity.teos10_saar', ['SP', 't_C', 'p_dbar', 'lat', 'lon'], sp_t, cv['SA_from_SP'], 'SA_g_kg', small('SA_from_SP'),
        'Inputs: Practical Salinity, in-situ temperature (ITS-90), sea pressure.')
    run('absolute_salinity.reference', ['SP', 't_C', 'p_dbar', 'lat', 'lon'], sp_t, cv['SR_from_SP'], 'SR_g_kg', small('SR_from_SP'),
        'Reference Salinity from Practical Salinity.')
    run('ct.teos10', ['SA_g_kg', 't_C', 'p_dbar'], [cv['SA_chck_cast'], cv['t_chck_cast'], cv['p_chck_cast']], cv['CT_from_t'], 'CT_C',
        small('CT_from_t'), 'Inputs are Absolute Salinity, in-situ temperature and sea pressure.')
    run('density.teos10', ['SA_g_kg', 'CT_C', 'p_dbar'], sa_ct, cv['rho'], 'rho_kg_m3', small('rho'),
        'Inputs are already Absolute Salinity and Conservative Temperature; in-situ density.')
    run('sound.teos10', ['SA_g_kg', 'CT_C', 'p_dbar'], sa_ct, cv['sound_speed'], 'sound_speed_m_s', small('sound_speed'),
        'Inputs are already Absolute Salinity and Conservative Temperature.')
    run('spice.mcdougall_krzysik', ['SA_g_kg', 'CT_C', 'p_dbar'], sa_ct, cv['spiciness0'], 'spiciness0_kg_m3', small('spiciness0'),
        'Inputs are already Absolute Salinity and Conservative Temperature; spiciness referenced to 0 dbar.')
    run('steric.dynamic_height', ['SA_g_kg', 'CT_C', 'p_dbar'], sa_ct, cv['geo_strf_dyn_height'], 'dyn_height_anomaly_m2_s2',
        {'rel': 1e-6, 'abs': 1e-4}, f'Inputs are already Absolute Salinity and Conservative Temperature. Report the dynamic height anomaly '
        f'(geostrophic streamfunction, m2 s-2) at each bottle relative to the reference pressure {float(cv["pr"]):g} dbar, per cast.')
    # N2 sits at mid-pressures between adjacent bottles.
    rows_in = [[c + 1, j + 1, *[f'{v[j, c]:.15g}' for v in sa_ct], f'{lat[c]:.15g}'] for c, j in cells]
    rows_out = [[c + 1, j + 1, f'{cv["p_mid_n2"][j, c]:.15g}', f'{cv["n2"][j, c]:.15g}'] for c in range(3) for j in range(44) if np.isfinite(cv['n2'][j, c])]
    case(ctx, 'n2.teos10', inputs={'input.csv': (['cast', 'level', 'SA_g_kg', 'CT_C', 'p_dbar', 'lat'], rows_in)}, keys=['cast', 'level'],
         columns=['cast', 'level', 'p_mid_dbar', 'N2_s2'], expected=(['cast', 'level', 'p_mid_dbar', 'N2_s2'], rows_out), source=src,
         kind='check_values', tolerance={'N2_s2': {'rel': 1e-6, 'abs': 1e-12}, 'p_mid_dbar': {'rel': 1e-9, 'abs': 1e-6}},
         notes='Inputs are already Absolute Salinity and Conservative Temperature. One row per adjacent pair of bottles; level is the upper bottle of the pair.')
    print('teos10: 9 fixtures')


# ── NOAA CO-OPS: harmonics, predictions, datums, sea-level trends ───────────
def coops_tides(ctx):
    rows = coops('hourly_height', '20230101', '20231231')
    hourly = (['time_utc', 'water_level_m'], [[r['Date Time'], r['Water Level']] for r in rows if r.get('Water Level')])
    hc = json.loads(get(COOPS_MD.format(TIDE_STATION, 'harcon')))['HarmonicConstituents']
    major = {'M2', 'S2', 'N2', 'K1', 'O1'}
    exp = (['constituent', 'amplitude_m', 'phase_gmt_deg'], [[c['name'], c['amplitude'], c['phase_GMT']] for c in hc if c['name'] in major])
    tol = {'amplitude_m': {'rel': 0.03, 'abs': 0.01}, 'phase_gmt_deg': {'rel': 0, 'abs': 4}}
    src = f'NOAA CO-OPS published harmonic constituents, station {TIDE_STATION} (San Francisco)'
    note = 'One year of hourly heights (2023, UTC, metres above MSL). Report amplitude and Greenwich phase lag (degrees, 0-360) of M2, S2, N2, K1 and O1.'
    for mid in ('harmonic.utide', 'harmonic.t_tide'):
        case(ctx, mid, inputs={'input.csv': hourly}, keys=['constituent'], columns=exp[0], expected=exp, source=src, kind='published',
             tolerance=tol, notes=note)
    pred = coops('predictions', '20240101', '20240131', interval='h')
    case(ctx, 'prediction.noaa_harmonic',
         inputs={'input.csv': (['constituent', 'amplitude_m', 'phase_gmt_deg', 'speed_deg_per_hour'], [[c['name'], c['amplitude'], c['phase_GMT'], c['speed']] for c in hc])},
         keys=['time_utc'], columns=['time_utc', 'prediction_m'],
         expected=(['time_utc', 'prediction_m'], [[r['Date Time'], r['Prediction']] for r in pred]),
         source=f'NOAA CO-OPS harmonic predictions (product=predictions), station {TIDE_STATION}', kind='published',
         params={'start': '2024-01-01 00:00', 'end': '2024-01-31 23:00', 'interval': 'hourly', 'time_zone': 'UTC', 'datum': 'MSL'},
         tolerance={'prediction_m': {'rel': 0, 'abs': 0.02}}, exact=[],
         notes='Constituents are the published set (amplitudes in metres, Greenwich epochs). Heights refer to MSL, so Z0 = 0. time_utc as YYYY-MM-DD HH:MM.')
    print('coops: harmonics and predictions')


def coops_datums(ctx):
    hl, hh = [], []
    for y in range(NTDE[0], NTDE[1] + 1):
        hl += [[r['Date Time'], r['Water Level'], r.get('TY') or r.get('Type')] for r in coops('high_low', f'{y}0101', f'{y}1231', datum='STND') if r.get('Water Level')]
        hh += [[r['Date Time'], r['Water Level']] for r in coops('hourly_height', f'{y}0101', f'{y}1231', datum='STND') if r.get('Water Level')]
        time.sleep(0.3)
    d = {x['name']: x['value'] for x in json.loads(get(COOPS_MD.format(TIDE_STATION, 'datums')))['datums']}
    want = ['MHHW', 'MHW', 'MSL', 'MTL', 'MLW', 'MLLW', 'DTL']
    case(ctx, 'datums.noaa_first_reduction',
         inputs={'input_high_low.csv': (['time_utc', 'water_level_m', 'type'], hl), 'input_hourly.csv': (['time_utc', 'water_level_m'], hh)},
         keys=['datum'], columns=['datum', 'value_m'], expected=(['datum', 'value_m'], [[k, d[k]] for k in want if k in d]),
         source=f'NOAA CO-OPS published tidal datums, station {TIDE_STATION}, National Tidal Datum Epoch 1983-2001', kind='published',
         tolerance={'value_m': {'rel': 0, 'abs': 0.006}},
         notes='Heights in metres above station datum (STND), 1983-2001. Tide types: HH higher high, H high, L low, LL lower low. '
               'Average monthly means over the 228 months of the epoch.')
    print('coops: datums')


def sea_level_trends(ctx):
    # The CO-OPS sea level trends service no longer answers per station, so the reference
    # values come from the reference implementation (nlme::gls with AR(1) errors).
    rows = []
    for st in TREND_STATIONS:
        rows += [[st, r['Year'], r['Month'], r['MSL']] for r in
                 coops('monthly_mean', f'{TREND_YEARS[0]}0101', f'{TREND_YEARS[1]}1231', datum='STND', station=st) if r.get('MSL')]
        time.sleep(0.3)
    head = ['station', 'year', 'month', 'msl_m']
    write_csv(ctx.work / 'sealevel_monthly.csv', head, rows)
    rscript(ctx, 'sealevel', str(ctx.work), str(ctx.cov), str(ctx.refs))
    case(ctx, 'trend.gls_ar1', inputs={'input.csv': (head, rows)}, keys=['station'], columns=['station', 'trend_mm_yr', 'ci95_mm_yr'],
         source=f'R package nlme (gls with corAR1, maximum likelihood) on NOAA CO-OPS monthly mean sea level, {TREND_YEARS[0]}-{TREND_YEARS[1]}',
         kind='reference_implementation', params={'remove_seasonal_cycle': True, 'error_model': 'AR(1)', 'estimation': 'maximum likelihood'},
         tolerance={'trend_mm_yr': {'rel': 0.005, 'abs': 0.01}, 'ci95_mm_yr': {'rel': 0.03, 'abs': 0.01}},
         notes='Monthly mean sea level (metres above station datum), with gaps. Remove the mean seasonal cycle (the mean of each calendar month) '
               'before fitting; time in decimal years at mid-month; AR(1) errors in month order with gaps respected. '
               'ci95_mm_yr is the half-width of the 95 % interval (1.96 standard errors).')
    print(f'trends: {len(TREND_STATIONS)} stations')


# ── NDBC wave spectra ───────────────────────────────────────────────────────
def ndbc_table(text):
    lines = [l for l in text.splitlines() if l.strip()]
    head = lines[0].lstrip('#').split()
    return head, [l.split() for l in lines if not l.startswith('#')]


def waves(ctx):
    sh, sp = ndbc_table(get(NDBC.format(f'{WAVE_BUOY}w{WAVE_YEAR}.txt.gz', 'swden')).decode())
    mh, met = ndbc_table(get(NDBC.format(f'{WAVE_BUOY}h{WAVE_YEAR}.txt.gz', 'stdmet')).decode())
    sp = [r for r in sp if int(r[1]) == WAVE_MONTH and all(float(v) < 999 for v in r[5:])]
    iw, ip = mh.index('WVHT'), mh.index('DPD')
    stamp = lambda r: f'{r[0]}-{int(r[1]):02d}-{int(r[2]):02d} {int(r[3]):02d}:{int(r[4]):02d}'  # noqa: E731
    met_full = {stamp(r): r for r in met if float(r[iw]) < 99 and float(r[ip]) < 99}
    met_hour = {stamp(r)[:13]: r for r in met_full.values()}
    rows_in, rows_out = [], []
    for r in sp:
        m = met_full.get(stamp(r)) or met_hour.get(stamp(r)[:13])
        if m:
            rows_in.append([stamp(r), *r[5:]])
            rows_out.append([stamp(r), m[iw], m[ip]])
    case(ctx, 'waves.spectral_moments', inputs={'input.csv': (['time_utc', *[f'f{h}' for h in sh[5:]]], rows_in)}, keys=['time_utc'],
         columns=['time_utc', 'Hm0_m', 'Tp_s'], expected=(['time_utc', 'Hm0_m', 'Tp_s'], rows_out),
         source=f'NDBC standard meteorological WVHT and DPD for buoy {WAVE_BUOY}, computed from the same spectra', kind='published',
         tolerance={'Hm0_m': {'rel': 0.03, 'abs': 0.05}, 'Tp_s': {'rel': 0, 'abs': 0.02}},
         notes=f'Non-directional variance density spectra (m2/Hz), buoy {WAVE_BUOY}, {WAVE_YEAR}-{WAVE_MONTH:02d}; column names give the band '
               'centre frequency in Hz. Band widths follow from the spacing of the centre frequencies.')
    print(f'waves: {len(rows_out)} spectra')


# ── ENSO: sliding-base anomalies and ONI (NOAA CPC) ─────────────────────────
def enso(ctx):
    rows = [l.split() for l in get(CPC + 'detrend.nino34.ascii.txt').decode().splitlines()[1:] if l.strip()]
    sst = (['year', 'month', 'nino34_sst_c'], [[r[0], r[1], r[2]] for r in rows])
    case(ctx, 'anomaly.sliding_base', inputs={'input.csv': sst}, keys=['year', 'month'], columns=['year', 'month', 'anomaly_c'],
         expected=(['year', 'month', 'anomaly_c'], [[r[0], r[1], r[4]] for r in rows]),
         source='NOAA CPC monthly Nino 3.4 anomalies from centred 30-year base periods (detrend.nino34.ascii.txt)', kind='published',
         tolerance={'anomaly_c': {'rel': 0, 'abs': 0.015}}, notes='Monthly ERSSTv5 Nino 3.4 area-mean SST. Use the NOAA CPC base-period convention.')
    oni = [l.split() for l in get(CPC + 'oni.ascii.txt').decode().splitlines()[1:] if l.strip()]
    case(ctx, 'enso.oni_cpc', inputs={'input.csv': sst}, keys=['year', 'season'], columns=['year', 'season', 'oni_c'],
         expected=(['year', 'season', 'oni_c'], [[r[1], r[0], r[3]] for r in oni]),
         source='NOAA CPC Oceanic Nino Index (oni.ascii.txt)', kind='published', tolerance={'oni_c': {'rel': 0, 'abs': 0.015}},
         notes='The input is already the Nino 3.4 area mean. Seasons are labelled DJF, JFM, ..., NDJ, with the year of the middle month.')
    print('enso: anomalies and ONI')


# ── Published worked examples ───────────────────────────────────────────────
def worked_examples(ctx):
    case(ctx, 'et0.fao56_pm',
         inputs={'input.csv': (['case', 'day_of_year', 'lat_deg', 'elevation_m', 'tmax_c', 'tmin_c', 'rhmax_pct', 'rhmin_pct', 'wind_10m_km_h', 'sunshine_h'],
                               [['fao56_ex18', 187, 50.80, 100, 21.5, 12.3, 84, 63, 10, 9.25]])},
         keys=['case'], columns=['case', 'es_kpa', 'ea_kpa', 'rn_mj_m2_day', 'et0_mm_day'],
         expected=(['case', 'es_kpa', 'ea_kpa', 'rn_mj_m2_day', 'et0_mm_day'], [['fao56_ex18', 1.997, 1.409, 13.28, 3.9]]),
         source='Allen et al. (1998), FAO Irrigation and Drainage Paper 56, Example 18 (Brussels, 6 July)', kind='published',
         tolerance={'es_kpa': {'rel': 0, 'abs': 0.004}, 'ea_kpa': {'rel': 0, 'abs': 0.004}, 'rn_mj_m2_day': {'rel': 0, 'abs': 0.06}, 'et0_mm_day': {'rel': 0, 'abs': 0.06}},
         notes='Wind is measured at 10 m. Soil heat flux is negligible for a day. Albedo 0.23; Angstrom coefficients a = 0.25, b = 0.50.')
    apha = [(0, 14.621), (5, 12.770), (10, 11.288), (15, 10.084), (20, 9.092), (25, 8.263), (30, 7.559)]
    case(ctx, 'wq.dosat.garcia_benson', inputs={'input.csv': (['temperature_c', 'salinity_psu', 'pressure_mmhg'], [[t, 0, 760] for t, _ in apha])},
         keys=['temperature_c'], columns=['temperature_c', 'do_sat_mg_l'], expected=(['temperature_c', 'do_sat_mg_l'], [[t, v] for t, v in apha]),
         source='Benson and Krause (1984) oxygen solubility in fresh water at 1 atm, as tabulated in Standard Methods 4500-O and USGS DOTABLES',
         kind='published', tolerance={'do_sat_mg_l': {'rel': 0, 'abs': 0.01}})
    print('worked examples: FAO-56, oxygen solubility')


def textbook(ctx):
    """Data sets from Coles (2001), Box et al. and Koenker (2005), exported from the R packages that distribute them."""
    rscript(ctx, 'export', str(ctx.work))
    rd = lambda f: (lambda rows: (rows[0], rows[1:]))(list(csv.reader(open(ctx.work / f))))  # noqa: E731
    # One row per data set (key 'case'), one column per quantity, so each quantity has its own tolerance.
    wide = lambda name, vals: (['case', *vals], [[name, *vals.values()]])  # noqa: E731
    one_row = 'One row with case = {}.'
    case(ctx, 'gev.mle_profile', inputs={'input.csv': rd('portpirie.csv')}, keys=['case'], columns=['case', 'mu', 'sigma', 'xi', 'rl10', 'rl100'],
         expected=wide('portpirie', {'mu': 3.87, 'sigma': 0.198, 'xi': -0.050, 'rl10': 4.30, 'rl100': 4.69}),
         source='Coles (2001), Section 3.4.1: Port Pirie annual maximum sea levels, GEV maximum-likelihood estimates and return levels',
         kind='published', tolerance={'mu': {'rel': 0, 'abs': 0.006}, 'sigma': {'rel': 0, 'abs': 0.0006}, 'xi': {'rel': 0, 'abs': 0.0006}, 'rl*': {'rel': 0, 'abs': 0.006}},
         notes=one_row.format('portpirie') + ' xi is the shape (positive for a heavy upper tail); rl10 and rl100 are the 10- and 100-year return levels (m).')
    case(ctx, 'gpd.mle', inputs={'input.csv': rd('rain.csv')}, keys=['case'], columns=['case', 'n_exceed', 'sigma', 'xi', 'rl100'],
         expected=wide('rain', {'n_exceed': 152, 'sigma': 7.44, 'xi': 0.184, 'rl100': 106.3}),
         source='Coles (2001), Section 4.4.1: daily rainfall, south-west England, GPD above 30 mm', kind='published',
         params={'threshold_mm': 30, 'decluster': 'none', 'observations_per_year': 365},
         tolerance={'n_exceed': {'rel': 0, 'abs': 0}, 'sigma': {'rel': 0, 'abs': 0.006}, 'xi': {'rel': 0, 'abs': 0.0006}, 'rl100': {'rel': 0, 'abs': 0.06}},
         notes=one_row.format('rain') + ' Exceedances are values above 30 mm; rl100 is the 100-year return level (mm).')
    case(ctx, 'sarima.ml', inputs={'input.csv': rd('airpassengers.csv')}, keys=['case'], columns=['case', 'ma1', 'sma1'],
         expected=wide('airline', {'ma1': -0.40, 'sma1': -0.56}),
         source='Box-Jenkins airline model (0,1,1)x(0,1,1)12 for log international airline passengers (Series G), exact maximum likelihood',
         kind='published', params={'transform': 'natural log', 'order': [0, 1, 1], 'seasonal_order': [0, 1, 1, 12]},
         tolerance={'*': {'rel': 0, 'abs': 0.006}},
         notes=one_row.format('airline') + ' Moving-average coefficients in the convention x_t = e_t + theta e_(t-1).')
    case(ctx, 'quantreg.koenker_bassett', inputs={'input.csv': rd('engel.csv')}, keys=['case'], columns=['case', 'intercept', 'slope'],
         expected=wide('engel', {'intercept': 81.48, 'slope': 0.5602}),
         source='Koenker (2005), Engel food-expenditure data, median regression of food expenditure on income', kind='published',
         params={'tau': 0.5, 'response': 'foodexp', 'covariate': 'income'}, notes=one_row.format('engel'),
         tolerance={'intercept': {'rel': 0, 'abs': 0.006}, 'slope': {'rel': 0, 'abs': 0.0001}})
    print('textbook examples: 4 fixtures')


# ── WRTDS (EGRET user-guide example) ────────────────────────────────────────
def wrtds(ctx):
    if not (ctx.work / 'choptank_annual.csv').exists():
        rscript(ctx, 'export', str(ctx.work))
    info = json.loads((ctx.work / 'choptank_info.json').read_text())
    params = {k: info[k] for k in ('windowY', 'windowQ', 'windowS', 'minNumObs', 'minNumUncen', 'edgeAdjust')}
    inputs = {n: (lambda rows: (rows[0], rows[1:]))(list(csv.reader(open(ctx.work / f)))) for n, f in
              (('input_sample.csv', 'choptank_sample.csv'), ('input_daily.csv', 'choptank_daily.csv'))}
    ann = list(csv.DictReader(open(ctx.work / 'choptank_annual.csv')))
    src = f'Hirsch and De Cicco (2015), EGRET user guide example: {info["site"]}, {info["parameter"]} ({info["units"]}); results of the fitted model distributed with EGRET'
    note = 'Censored samples have conc_low_mgl < conc_high_mgl (uncensored = 0). Discharge in m3/s; flux in kg/day. Water years start 1 October.'
    tol = {'*': {'rel': 0.01, 'abs': 1e-3}}
    case(ctx, 'wq.load.wrtds', inputs=inputs, keys=['water_year'], columns=['water_year', 'conc_mgl', 'flux_kg_day'],
         expected=(['water_year', 'conc_mgl', 'flux_kg_day'], [[a['water_year'], a['conc_mgl'], a['flux_kg_day']] for a in ann]),
         source=src, kind='reference_implementation', params=params, tolerance=tol, notes=note + ' Report water-year means of daily estimates.')
    case(ctx, 'wq.fn.stationary', inputs=inputs, keys=['water_year'], columns=['water_year', 'fn_conc_mgl', 'fn_flux_kg_day'],
         expected=(['water_year', 'fn_conc_mgl', 'fn_flux_kg_day'], [[a['water_year'], a['fn_conc_mgl'], a['fn_flux_kg_day']] for a in ann]),
         source=src, kind='reference_implementation', params=params, tolerance=tol, notes=note + ' Report water-year means of flow-normalized daily values.')
    case(ctx, 'wq.diag.flux_bias', inputs=inputs, keys=['statistic'], columns=['statistic', 'value'],
         expected=(['statistic', 'value'], list(csv.reader(open(ctx.work / 'choptank_fluxbias.csv')))[1:]),
         source=src, kind='reference_implementation', params=params, tolerance={'value': {'rel': 0.02, 'abs': 0.002}},
         notes=note + ' One row, statistic = flux_bias: the combined flux bias statistic from the cross-validated sample estimates.')
    print('wrtds: 3 fixtures')


# ── Streamflow statistics, climate-division indices, peaks (R reference) ────
def agency_series(ctx):
    raw = ctx.work / 'usgs'
    raw.mkdir(exist_ok=True)
    daily = list(csv.DictReader(open(usgs('daily', FLOW_SITE, raw, FLOW_START, FLOW_END))))
    by_wy, by_mon = {}, {}
    for r in daily:
        y, m = int(r['date'][:4]), int(r['date'][5:7])
        v = float(r['flow_cfs'])
        by_wy.setdefault(y + (m >= 10), []).append(v)
        by_mon.setdefault((y, m), []).append(v)
    ann = [[wy, round(sum(v) / len(v), 3)] for wy, v in sorted(by_wy.items()) if len(v) >= 365]
    mon = [[y, m, round(sum(v) / len(v), 3)] for (y, m), v in sorted(by_mon.items()) if len(v) >= 28]
    write_csv(ctx.work / 'annual_flow.csv', ['water_year', 'mean_flow_cfs'], ann)
    write_csv(ctx.work / 'monthly_flow.csv', ['year', 'month', 'mean_flow_cfs'], mon)
    peaks = [[r['water_year'], r['flow_cfs']] for r in csv.DictReader(open(usgs('peaks', FLOW_SITE, raw))) if r['flow_cfs']]
    write_csv(ctx.work / 'peaks.csv', ['water_year', 'peak_cfs'], peaks)

    series = {e: parse_climdiv(climdiv_file(e)[1]) for e in ('pcpndv', 'tmpcdv', 'tmaxdv', 'tmindv')}
    f2c = lambda v: round((v - 32) * 5 / 9, 3)  # noqa: E731
    clim = []
    for y in range(CLIMDIV_YEARS[0], CLIMDIV_YEARS[1] + 1):
        p, t, tx, tn = (series[e][(CLIMDIV_DIV, y)] for e in ('pcpndv', 'tmpcdv', 'tmaxdv', 'tmindv'))
        for m in range(12):
            clim.append([y, m + 1, round(p[m] * 25.4, 2), f2c(t[m]), f2c(tx[m]), f2c(tn[m])])
    clim_head = ['year', 'month', 'precip_mm', 'tmean_c', 'tmax_c', 'tmin_c']
    write_csv(ctx.work / 'climdiv.csv', clim_head, clim)
    (ctx.work / 'climdiv.json').write_text(json.dumps({'division': CLIMDIV_DIV, 'latitude': CLIMDIV_LAT}))
    (ctx.cov / 'spei.loglogistic').mkdir(parents=True, exist_ok=True)
    rscript(ctx, 'reference', str(ctx.work), str(ctx.cov), str(ctx.refs))

    impl = 'reference_implementation'
    stat = ['statistic', 'value']
    flow_src = f'USGS {FLOW_SITE} (Potomac River near Washington, D.C., Little Falls), water years {ann[0][0]}-{ann[-1][0]}, via hydro-fetch-usgs'
    annual = {'input.csv': (['water_year', 'mean_flow_cfs'], ann)}
    rel = {'*': {'rel': 0.005, 'abs': 1e-6}}
    for mid, src, extra in (
        ('trend.mann_kendall_sen', 'R package trend (mk.test, sens.slope)', {}),
        ('trend.mk_hamed_rao', 'R package modifiedmk (mmkh)', {'tolerance': {'*': {'rel': 0.03, 'abs': 1e-4}}}),
        ('acf.ljungbox', 'R package stats (Box.test, acf)', {'params': {'lags': 10}, 'notes': 'Rows Q and p_value (10 lags) and r1-r3, the sample autocorrelations at lags 1-3.'}),
        ('arima.ml', 'R package stats (arima, exact ML)', {'params': {'transform': 'natural log', 'order': [1, 0, 0], 'mean': True},
                                                          'notes': 'Rows ar1, intercept (the mean of the log series), sigma2 and loglik.'}),
    ):
        case(ctx, mid, inputs=annual, keys=['statistic'], columns=stat, source=f'{src} on {flow_src}', kind=impl,
             tolerance=extra.get('tolerance', rel), exact=extra.get('exact'), params=extra.get('params'),
             notes=extra.get('notes', 'Rows as in the expected statistic names: S, var_S (with tie correction), z, p_value (two-sided), sen_slope (cfs per year).'))
    seg = 'change_year is the last year of the first segment. One row, series = annual_mean_flow.'
    case(ctx, 'changepoint.pettitt', inputs=annual, keys=['series'], columns=['series', 'K', 'change_year', 'p_value'], exact=['change_year'],
         source=f'R package trend (pettitt.test) on {flow_src}', kind=impl, tolerance=rel, notes=seg)
    case(ctx, 'changepoint.snht', inputs=annual, keys=['series'], columns=['series', 'T', 'change_year'], exact=['change_year'],
         source=f'R package trend (snh.test) on {flow_src}', kind=impl, tolerance=rel, notes=seg)
    case(ctx, 'changepoint.pelt', inputs=annual, keys=['series'], columns=['series', 'n_changes', 'change_years'], exact=['n_changes', 'change_years'],
         source=f'R package changepoint (cpt.meanvar, PELT) on {flow_src}', kind=impl,
         params={'transform': 'natural log', 'cost': 'normal mean and variance', 'penalty': 'MBIC', 'min_segment_length': 5},
         notes='One row, series = annual_mean_flow. change_years lists the last year of each segment before a change, separated by ";" ("none" if there are none).')
    case(ctx, 'trend.seasonal_kendall', inputs={'input.csv': (['year', 'month', 'mean_flow_cfs'], mon)}, keys=['statistic'], columns=stat,
         source=f'R package trend (smk.test, sea.sens.slope) on monthly means of {flow_src}', kind=impl, tolerance=rel,
         notes='Seasons are calendar months; no correction for dependence between seasons. Rows S, var_S, z, p_value, sen_slope (cfs per year).')

    clim_in = {'input.csv': (clim_head, clim)}
    div = f'NOAA nClimDiv division {CLIMDIV_DIV} (Louisiana, southeast), {CLIMDIV_YEARS[0]}-{CLIMDIV_YEARS[1]}'
    ym = ['year', 'month']
    case(ctx, 'pet.thornthwaite', inputs=clim_in, keys=ym, columns=[*ym, 'pet_mm'], source=f'R package SPEI (thornthwaite) on {div}', kind=impl,
         params={'latitude_deg': CLIMDIV_LAT}, tolerance={'pet_mm': {'rel': 0.005, 'abs': 0.05}}, notes='Monthly PET totals, mm.')
    case(ctx, 'pet.hargreaves', inputs=clim_in, keys=ym, columns=[*ym, 'pet_mm'], source=f'R package SPEI (hargreaves) on {div}', kind=impl,
         params={'latitude_deg': CLIMDIV_LAT}, tolerance={'pet_mm': {'rel': 0.01, 'abs': 0.1}},
         notes='Monthly ET0 totals, mm, with extraterrestrial radiation for the middle of each month.')
    case(ctx, 'spi.gamma_pwm', inputs=clim_in, keys=ym, columns=[*ym, 'spi3', 'spi12'], source=f'R package SPEI (spi) on {div}', kind=impl,
         params={'scales_months': [3, 12], 'calibration': 'whole record'}, tolerance={'spi*': {'rel': 0, 'abs': 0.01}},
         notes='Rows from the first month where both indices are defined.')
    case(ctx, 'spei.loglogistic', inputs={}, keys=ym, columns=[*ym, 'spei3', 'spei12'], source=f'R package SPEI (spei) on {div}', kind=impl,
         params={'scales_months': [3, 12], 'calibration': 'whole record'}, tolerance={'spei*': {'rel': 0, 'abs': 0.01}},
         notes='pet_mm is Thornthwaite PET; the water balance is precip_mm - pet_mm. Rows from the first month where both indices are defined.')

    peak_in = {'input.csv': (['water_year', 'peak_cfs'], peaks)}
    psrc = f'R package lmom on USGS {FLOW_SITE} annual peaks ({len(peaks)} water years), via hydro-fetch-usgs'
    case(ctx, 'lmoments.unbiased', inputs=peak_in, keys=['statistic'], columns=stat, source=psrc, kind=impl, tolerance=rel,
         notes='Rows l1, l2, t3, t4.')
    case(ctx, 'gev.lmoments', inputs=peak_in, keys=['statistic'], columns=stat, source=psrc, kind=impl, tolerance=rel,
         params={'return_periods': [2, 10, 50, 100]},
         notes="Rows location, scale, shape_k (Hosking's convention, k = -xi) and q2, q10, q50, q100 (cfs).")
    case(ctx, 'ffa.lmoments', inputs=peak_in, keys=['statistic'], columns=stat, source=psrc, kind=impl, tolerance=rel,
         params={'distribution': 'Pearson type III on log10 flows', 'aep': [0.5, 0.1, 0.02, 0.01]},
         notes='Rows mu_log10, sigma_log10, gamma_log10 and q_aep0.5, q_aep0.1, q_aep0.02, q_aep0.01 (cfs).')
    print('agency series: 16 fixtures')


# ── Watershed delineation from a DEM ────────────────────────────────────────
def watersheds(ctx):
    outlets, areas, files = [], [], {}
    for s in DEM_SITES:
        site = json.loads(get(USGS_SITE.format(s)))
        lon, lat = site['geometry']['coordinates'][:2]
        area = site['properties'].get('drainage_area')
        basin = json.loads(get(NLDI_BASIN.format(s)))
        pts = []
        walk = lambda c: pts.append(c) if isinstance(c[0], (int, float)) else [walk(x) for x in c]  # noqa: E731
        for f in basin['features']:
            walk(f['geometry']['coordinates'])
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        pad = 0.01
        bbox = (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad)
        mid = math.cos(math.radians((bbox[1] + bbox[3]) / 2))
        w = min(4000, int((bbox[2] - bbox[0]) * 111320 * mid / 10))
        h = min(4000, int((bbox[3] - bbox[1]) * 111320 / 10))
        q = {'bbox': ','.join(f'{v:.6f}' for v in bbox), 'bboxSR': 4326, 'imageSR': 5070, 'size': f'{w},{h}', 'format': 'tiff',
             'pixelType': 'F32', 'noDataInterpretation': 'esriNoDataMatchAny', 'interpolation': 'RSP_BilinearInterpolation', 'f': 'image'}
        files[f'input_dem_{s}.tif'] = get(DEM + urllib.parse.urlencode(q))
        outlets.append([s, lat, lon])
        areas.append([s, round(float(area) * 2.589988, 3)])
        time.sleep(0.3)
    case(ctx, 'geo.watershed.d8', inputs={'input_outlets.csv': (['site', 'lat', 'lon'], outlets), **files}, keys=['site'],
         columns=['site', 'drainage_area_km2'], expected=(['site', 'drainage_area_km2'], areas),
         source='USGS published drainage areas of the gages (monitoring-location records)', kind='published',
         tolerance={'drainage_area_km2': {'rel': 0.05, 'abs': 0.1}},
         notes='USGS 3DEP DEMs (about 10 m, EPSG:5070), one per gage, covering the basin. Outlet coordinates are the published gage '
               'locations (WGS84); snap them to the highest flow accumulation within 100 m.')
    print(f'watersheds: {len(areas)} gages')


GROUPS = {'teos10': teos10, 'tides': coops_tides, 'datums': coops_datums, 'sltrends': sea_level_trends, 'waves': waves,
          'enso': enso, 'examples': worked_examples, 'textbook': textbook, 'wrtds': wrtds, 'agency': agency_series, 'watersheds': watersheds}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--coverage', required=True)
    ap.add_argument('--references', required=True)
    ap.add_argument('--rscript', default=None)
    ap.add_argument('--only', default=','.join(GROUPS))
    a = ap.parse_args()
    ctx = Ctx(Path(a.coverage).expanduser(), Path(a.references).expanduser(), a.rscript)
    failed = 0
    for g in a.only.split(','):
        try:
            GROUPS[g](ctx)
        except Exception as e:  # noqa: BLE001
            failed += 1
            print(f'coverage/{g}: FAILED {e}', file=sys.stderr)
    n = sum(1 for d in ctx.cov.iterdir() if (d / 'case.json').exists()) if ctx.cov.exists() else 0
    print(f'coverage: {n} fixtures ready{f", {failed} groups failed" if failed else ""}')


if __name__ == '__main__':
    main()
