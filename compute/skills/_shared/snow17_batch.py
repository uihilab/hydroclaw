"""
compute/skills/_shared/snow17_batch.py
SNOW-17 evaluations for calibration and sensitivity (calib.dds, sens.morris): many parameter sets per
container start. Each parameter set is one catchment (cat-1..cat-N, each draining to its own nexus) of
one ngen run in the CIROH NextGen In A Box image, with the same point forcing, so N SNOW-17 runs cost
one container launch. The set-up is the one of snow.snow17 (compute/methods/lib/python/snow.snow17.ngen.py,
checked against the snow17 repository test case): libsnow17bmi through bmi_fortran, NetCDF forcing at
the data's own step, an empty layer 1 carrying the model step (ngen 0.3.0), sneqv in m x 1000 = mm.

  forcing(p)                  daily (or sub-daily) precipitation and air temperature from p['file']
  observed_swe(p, d)          observed SWE (p['observed'] or a swe/wteq column), shifted by observed_lag_days
  water_years(idx, m0)        water year of each date
  image_for(model)            the pinned image of a container method in index.containers.json
  Snow17Batch(...).run(sets)  daily SWE (mm) of each parameter set, array (sets, days)
  season_stats(swe, wy)       per water year: peak SWE, its day of water year, melt-out day of water year
"""
import json
import sqlite3
import struct
from pathlib import Path

import netCDF4
import numpy as np
import pandas as pd

from hydroclaw import emit, fail, run_container

ALIASES = {'precipitation': ['precipitation_increment', 'prcp', 'precip', 'ppt', 'pr'],
           'air_temperature': ['tavg', 'tmean', 'tas', 'temperature', 'temp'],
           'snow_water_equivalent': ['swe', 'wteq', 'snw']}
LENGTH_MM = {'mm': 1.0, 'cm': 10.0, 'm': 1000.0, 'in': 25.4}
DEFAULTS = {'scf': 1.0, 'mfmax': 0.930472, 'mfmin': 0.137, 'uadj': 0.003103, 'si': 1515.0, 'pxtemp': 0.0, 'nmf': 0.15,
            'tipm': 0.2, 'mbase': 0.0, 'plwhc': 0.03, 'daygm': 0.3}
DEFAULT_SOURCE = ('snow17 repository test case ex1 (HHWM8IL) as in snow.snow17; scf 1.0 (no gauge-catch correction), '
                  'pxtemp 0 degC (the snow.snow17 Niwot check)')
ADC_POINT = [1.0] * 11
ORDER = ('scf', 'mfmax', 'mfmin', 'uadj', 'si', 'pxtemp', 'nmf', 'tipm', 'mbase', 'plwhc', 'daygm')


def _table(path, key):
    if not path:
        fail(f"input '{key}' is missing")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    t = pd.to_datetime(d[dc].astype(str), errors='coerce', utc=True).dt.tz_localize(None)
    d = d.assign(**{dc: t}).dropna(subset=[dc]).drop_duplicates(dc).set_index(dc).sort_index()
    d.index.name = 'date'
    return d


def _column(d, var, p, required=True):
    names = [var] + ALIASES.get(var, [])
    cols = [str(c) for c in d.columns]
    given = p.get(f'{var}_column')
    pick, unit = (given, '') if given in cols else (None, '')
    if given and given not in cols:
        fail(f"no column '{given}' (columns: {cols})")
    if pick is None:
        for n in names:
            hit = [c for c in cols if c.lower() == n or (c.lower().startswith(n + '_') and c.lower()[len(n) + 1:] in ('mm', 'cm', 'in', 'm', 'c', 'degc', 'f', 'k'))]
            if hit:
                pick = hit[0]
                break
    if pick is None:
        if required:
            fail(f'no {var} column (columns: {", ".join(cols)}); give {var}_column')
        return None, None
    unit = pick.lower().rsplit('_', 1)[-1] if '_' in pick else ''
    v = pd.to_numeric(d[pick], errors='coerce')
    if var == 'air_temperature':
        v = (v - 32) * 5 / 9 if unit in ('f', 'degf') else v - 273.15 if unit == 'k' else v
    elif unit in LENGTH_MM:
        v = v * LENGTH_MM[unit]
    return v, pick


def forcing(p):
    d = _table(p.get('file'), 'file')
    if p.get('start'):
        d = d[d.index >= pd.Timestamp(p['start'])]
    if p.get('end'):
        d = d[d.index < pd.Timestamp(p['end']) + pd.Timedelta(days=1)]
    pr, pc = _column(d, 'precipitation', p)
    ta, tc = _column(d, 'air_temperature', p)
    step = pd.Series(d.index).diff().dropna().mode().iloc[0]
    dt = int(step.total_seconds())
    if dt <= 0 or dt % 3600 or 86400 % dt:
        fail(f'the forcing step is {step}; SNOW-17 needs whole hours that divide 24 h')
    grid = pd.date_range(d.index[0], d.index[-1], freq=f'{dt}s')
    pr, ta = pr.reindex(grid), ta.reindex(grid)
    ok = pr.notna() & ta.notna()
    if not ok.any():
        fail('no time step has both precipitation and air temperature')
    first, last = ok.idxmax(), ok[::-1].idxmax()
    pr, ta, ok = pr.loc[first:last], ta.loc[first:last], ok.loc[first:last]
    if not ok.all():
        miss = ok[~ok].index
        fail(f'{len(miss)} steps between {first:%Y-%m-%d} and {last:%Y-%m-%d} lack precipitation or air temperature '
             f'(first: {", ".join(f"{x:%Y-%m-%d}" for x in miss[:5])}); fill them or shorten the period')
    if (pr < 0).any():
        fail(f'negative precipitation on {(pr < 0).sum()} steps')
    return d, pr, ta, dt, [pc, tc]


def observed_swe(p, d):
    if p.get('observed') and str(p.get('observed')) != str(p.get('file')):
        o, oc = _column(_table(p['observed'], 'observed'), 'snow_water_equivalent', p)
    else:
        o, oc = _column(d, 'snow_water_equivalent', p)
    lag = int(p.get('observed_lag_days') if p.get('observed_lag_days') not in (None, '') else 1)
    o = o.groupby(o.index.normalize()).last()
    if lag:
        o = o.shift(-lag, freq='D')
    return o.dropna(), oc, lag


def water_years(idx, m0=10):
    idx = pd.DatetimeIndex(idx)
    return np.where(idx.month >= m0, idx.year + 1, idx.year) if m0 > 1 else idx.year.to_numpy()


def image_for(model):
    ix = Path(__file__).resolve().parents[2] / 'methods' / 'lib' / 'index.containers.json'
    entry = json.loads(ix.read_text(encoding='utf-8')).get(str(model))
    if not entry or not entry.get('image'):
        fail(f"model '{model}' is not a container method of the library (index.containers.json)")
    if not str(model).startswith('snow.snow17@'):
        fail(f"model '{model}': batch evaluation is set up for SNOW-17 (snow.snow17@container:awiciroh/ciroh-ngen-image)")
    return entry['image']


def season_stats(swe, wy, thr=1.0):
    """swe: daily Series. Per water year: peak (mm), peak day of water year, melt-out day of water year."""
    out = {}
    for y in np.unique(wy):
        s = swe[wy == y]
        start = pd.Timestamp(f'{y - 1}-10-01')
        pk = s.idxmax()
        gone = s.loc[pk:][s.loc[pk:] <= thr]
        out[int(y)] = {'peak_swe': float(s.max()), 'peak_swe_date': int((pk - start).days) + 1,
                       'melt_out_date': int((gone.index[0] - start).days) + 1 if len(gone) and s.max() > thr else np.nan}
    return out


def _gp(wkb, xs, ys):
    return b'GP' + bytes([0, 3]) + struct.pack('<i4d', 4326, min(xs), max(xs), min(ys), max(ys)) + wkb


class Snow17Batch:
    def __init__(self, work, pr, ta, dt, lat, elev, image, lon=0.0, adc=None):
        self.work, self.pr, self.ta, self.dt = Path(work), pr, ta, dt
        self.lat, self.elev, self.image, self.lon = float(lat), float(elev), image, float(lon or 0.0)
        self.adc = list(adc) if adc is not None else ADC_POINT
        self.launches, self.runs = 0, 0

    def _gpkg(self, n):
        path = self.work / 'config' / 'hydrofabric.gpkg'
        path.unlink(missing_ok=True)
        db = sqlite3.connect(path)
        db.executescript("""
PRAGMA application_id = 1196444487; PRAGMA user_version = 10400;
CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL,
  organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE, description TEXT DEFAULT '',
  last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER);
CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL,
  srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, PRIMARY KEY (table_name, column_name));
CREATE TABLE divides (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom POLYGON, divide_id TEXT, toid TEXT, areasqkm REAL);
CREATE TABLE nexus (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom POINT, id TEXT, toid TEXT);
""")
        db.executemany('INSERT INTO gpkg_spatial_ref_sys VALUES (?, ?, ?, ?, ?, ?)', [
            ('Undefined cartesian SRS', -1, 'NONE', -1, 'undefined', None), ('Undefined geographic SRS', 0, 'NONE', 0, 'undefined', None),
            ('WGS 84', 4326, 'EPSG', 4326, 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],'
             'PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]', None)])
        x0, y0 = self.lon, self.lat
        for name, gtype in (('divides', 'POLYGON'), ('nexus', 'POINT')):
            db.execute('INSERT INTO gpkg_contents (table_name, data_type, identifier, min_x, min_y, max_x, max_y, srs_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                       (name, 'features', name, x0 - 0.005, y0 - 0.005, x0 + 0.005 + 0.01 * n, y0 + 0.005, 4326))
            db.execute('INSERT INTO gpkg_geometry_columns VALUES (?, ?, ?, ?, ?, ?)', (name, 'geom', gtype, 4326, 0, 0))
        for k in range(1, n + 1):
            x = x0 + 0.01 * (k - 1)
            ring = [(x - 0.004, y0 - 0.004), (x + 0.004, y0 - 0.004), (x + 0.004, y0 + 0.004), (x - 0.004, y0 + 0.004), (x - 0.004, y0 - 0.004)]
            poly = struct.pack('<BIII', 1, 3, 1, len(ring)) + b''.join(struct.pack('<2d', *c) for c in ring)
            xs, ys = [c[0] for c in ring], [c[1] for c in ring]
            db.execute('INSERT INTO divides (geom, divide_id, toid, areasqkm) VALUES (?, ?, ?, ?)', (_gp(poly, xs, ys), f'cat-{k}', f'nex-{k}', 1.0))
            db.execute('INSERT INTO nexus (geom, id, toid) VALUES (?, ?, ?)', (_gp(struct.pack('<BI2d', 1, 1, x, y0 - 0.004), [x], [y0 - 0.004]), f'nex-{k}', 'wb-0'))
        db.commit()
        db.close()

    def run(self, sets):
        """sets: list of dicts with every SNOW-17 parameter. Returns daily SWE (mm), array (len(sets), days), and the days."""
        n, w, dt = len(sets), self.work, self.dt
        for sub in ('config', 'forcings', 'outputs'):
            (w / sub).mkdir(parents=True, exist_ok=True)
        for f in (w / 'outputs').glob('cat-*.csv'):
            f.unlink()
        self._gpkg(n)
        idx = self.pr.index
        secs = np.asarray((idx - pd.Timestamp('1970-01-01')).total_seconds(), dtype='float64')
        nc = netCDF4.Dataset(w / 'forcings' / 'forcings.nc', 'w', format='NETCDF4')
        nc.createDimension('catchment-id', n)
        nc.createDimension('time', len(idx))
        ids = nc.createVariable('ids', str, ('catchment-id',))
        for k in range(n):
            ids[k] = f'cat-{k + 1}'
        tv = nc.createVariable('Time', 'f8', ('catchment-id', 'time'))
        tv.units, tv.epoch_start = 's', '01/01/1970 00:00:00'
        tv[:, :] = np.tile(secs, (n, 1))
        pv = nc.createVariable('precip', 'f8', ('catchment-id', 'time'))
        pv.units = 'mm/s'
        pv[:, :] = np.tile(self.pr.to_numpy(dtype='float64') / dt, (n, 1))
        av = nc.createVariable('tair', 'f8', ('catchment-id', 'time'))
        av.units = 'degC'
        av[:, :] = np.tile(self.ta.to_numpy(dtype='float64'), (n, 1))
        nc.close()
        for k, s in enumerate(sets, 1):
            c = f'cat-{k}'
            lines = [f'hru_id {c}', 'hru_area 1.0', f'latitude {self.lat}', f'elev {self.elev}']
            lines += [f'{q} {float(s[q])}' for q in ORDER] + [f'adc{j} {a}' for j, a in enumerate(s.get('adc', self.adc), 1)]
            (w / 'config' / f'snow17_params-{c}.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
            (w / 'config' / f'snow17-{c}.namelist.input').write_text(
                f'&SNOW17_CONTROL\nmain_id = "{c}"\nn_hrus = 1\nforcing_root = "./forcings/not_read."\noutput_root = "./outputs/snow17."\n'
                f'snow17_param_file = "./config/snow17_params-{c}.txt"\noutput_hrus = 0\nstart_datehr = {idx[0]:%Y%m%d%H}\n'
                f'end_datehr = {idx[-1]:%Y%m%d%H}\nmodel_timestep = {dt}\nwarm_start_run = 0\nwrite_states = 0\n'
                f'snow_state_in_root = "./state."\nsnow_state_out_root = "./state."\n/\n', encoding='utf-8')
        real = {'global': {'formulations': [{'name': 'bmi_fortran', 'params': {
                    'model_type_name': 'bmi_fortran_snow17', 'library_file': '/dmod/shared_libs/libsnow17bmi.so',
                    'init_config': './config/snow17-{{id}}.namelist.input', 'allow_exceed_end_time': True,
                    'main_output_variable': 'sneqv', 'uses_forcing_file': False, 'output_variables': ['sneqv']}}],
                    'forcing': {'path': './forcings/forcings.nc', 'provider': 'NetCDF'}},
                'time': {'start_time': f'{idx[0]:%Y-%m-%d %H:%M:%S}', 'end_time': f'{idx[-1]:%Y-%m-%d %H:%M:%S}', 'output_interval': dt},
                'layers': [{'name': 'step for layer 0 (ngen 0.3.0 order)', 'id': 1, 'type': 'surface', 'time_step': dt, 'time_step_units': 's'}],
                'output_root': './outputs/'}
        # ngen 0.3.0 does not expand {{id}} in a single bmi_fortran formulation: one formulation per catchment
        form = real['global']['formulations'][0]['params']
        form['init_config'] = './config/snow17-cat-1.namelist.input'
        real['catchments'] = {f'cat-{k}': {'formulations': [{'name': 'bmi_fortran', 'params': {
            **form, 'init_config': f'./config/snow17-cat-{k}.namelist.input'}}], 'forcing': real['global']['forcing']}
            for k in range(1, n + 1)}
        (w / 'config' / 'realization.json').write_text(json.dumps(real, indent=2), encoding='utf-8')
        (w / 'partitions_1.json').write_text(json.dumps({'partitions': [{'id': 0, 'cat-ids': [f'cat-{k}' for k in range(1, n + 1)],
                                                         'nex-ids': [f'nex-{k}' for k in range(1, n + 1)], 'remote-connections': []}]}), encoding='utf-8')
        run_container(self.image, ['/work', 'auto', '1'], workdir=str(w))
        self.launches += 1
        self.runs += n
        per_day = int(86400 // dt)
        out, days = [], None
        for k in range(1, n + 1):
            f = w / 'outputs' / f'cat-{k}.csv'
            if not f.is_file():
                fail(f'ngen wrote no output for parameter set {k} ({f}); see {w / "container.log"}')
            r = pd.read_csv(f)
            r.columns = [str(c).strip() for c in r.columns]
            t = pd.to_datetime(r['Time'])
            if len(r) != len(idx) or t.iloc[0] != idx[0]:
                fail(f'ngen output for set {k} has {len(r)} rows from {t.iloc[0]}; expected {len(idx)} from {idx[0]}')
            day = (t + pd.Timedelta(seconds=dt - 1)).dt.normalize()
            g = pd.Series(r['sneqv'].to_numpy(dtype='float64') * 1000.0, index=day.to_numpy()).groupby(level=0)
            daily = g.last()[g.count() == per_day]
            days = daily.index if days is None else days
            out.append(daily.reindex(days).to_numpy())
        return np.vstack(out), pd.DatetimeIndex(days)


def _years(v):
    if v in (None, '', []):
        return []
    v = v if isinstance(v, (list, tuple)) else str(v).replace(';', ',').split(',')
    out = []
    for x in v:
        x = str(x).strip()
        if '-' in x and x.count('-') == 1 and all(t.strip().isdigit() for t in x.split('-')):
            a, b = (int(t) for t in x.split('-'))
            out += list(range(a, b + 1))
        elif x:
            out.append(int(x))
    return out


def prepare(p, out):
    """Forcing, observed SWE, calibration and validation water years, base parameters and the batch runner."""
    d, pr, ta, dt, used = forcing(p)
    lat = p.get('latitude', p.get('lat'))
    elev = p.get('elevation', p.get('elevation_m'))
    if lat in (None, '') or elev in (None, ''):
        fail('latitude (deg N) and elevation (m) of the station are required (fetch.snow.station reports lat and elevation_m)')
    image = image_for(p.get('model') or 'snow.snow17@container:awiciroh/ciroh-ngen-image')
    obs, oc, lag = observed_swe(p, d)
    m0 = int(p.get('year_start_month') or 10)
    sim_days = pd.DatetimeIndex(sorted(set(pr.index.normalize())))
    obs = obs[obs.index.isin(sim_days)]
    if len(obs) < 30:
        fail(f'observed SWE ({oc}) overlaps the forcing on {len(obs)} days only')
    wy = water_years(obs.index, m0)
    yrs = sorted(set(int(y) for y in wy))
    cal, val = _years(p.get('calibration_years')), _years(p.get('validation_years'))
    if not cal:
        k = max(1, int(round(len(yrs) * 2 / 3)))
        cal, val = yrs[:k], (val or yrs[k:])
        split = f'first two thirds of the {len(yrs)} water years'
    else:
        val = val or [y for y in yrs if y not in cal]
        split = 'given'
    bad = [y for y in cal + val if y not in yrs]
    if bad:
        fail(f'water years {bad} have no observed SWE in the record (water years present: {yrs})')
    base, sources = dict(DEFAULTS), {k: DEFAULT_SOURCE for k in DEFAULTS}
    fixed = p.get('fixed') or {}
    if isinstance(fixed, str):
        fixed = json.loads(fixed)
    adc = fixed.get('adc', ADC_POINT)
    for k, v in fixed.items():
        if k == 'adc':
            continue
        if k not in DEFAULTS:
            fail(f"fixed parameter '{k}' is not a SNOW-17 parameter ({list(ORDER)})")
        base[k], sources[k] = float(v), 'fixed (given)'
    if len(adc) != 11:
        fail(f'adc must have 11 ordinates, got {len(adc)}')
    runner = Snow17Batch(out('snow17_batch'), pr, ta, dt, lat, elev, image, lon=p.get('longitude'), adc=adc)
    return {'pr': pr, 'ta': ta, 'dt': dt, 'obs': obs, 'obs_column': oc, 'lag': lag, 'wy': wy, 'cal': cal, 'val': val,
            'split': split, 'base': base, 'sources': sources, 'adc': [float(a) for a in adc], 'runner': runner,
            'lat': float(lat), 'elev': float(elev), 'image': image, 'm0': m0, 'columns': used}


def bounds_of(spec):
    if isinstance(spec, str):
        spec = json.loads(spec)
    if not isinstance(spec, dict) or not spec:
        fail('parameter bounds must be a mapping {name: [low, high]}')
    names, lo, hi = [], [], []
    for k, v in spec.items():
        if k not in DEFAULTS:
            fail(f"'{k}' is not a SNOW-17 parameter ({list(ORDER)})")
        a, b = float(v[0]), float(v[1])
        if not a < b:
            fail(f'{k}: bounds {v} are not increasing')
        names.append(k); lo.append(a); hi.append(b)
    return names, np.array(lo), np.array(hi)


def metrics(sim, days, C, years):
    """KGE, NSE, RMSE and bias of daily SWE over the observed days of the given water years."""
    import spotpy.objectivefunctions as of
    s = pd.Series(sim, index=days).reindex(C['obs'].index)
    keep = np.isin(C['wy'], years) & s.notna().to_numpy()
    e, m = C['obs'].to_numpy()[keep], s.to_numpy()[keep]
    if len(e) < 10:
        return None
    return {'kge': float(of.kge(e, m)), 'nse': float(of.nashsutcliffe(e, m)), 'rmse_mm': float(of.rmse(e, m)),
            'bias_mm': float(np.mean(m - e)), 'days': int(len(e))}


class DDSCandidates:
    """Candidate draws of dynamically dimensioned search (Tolson and Shoemaker 2007, as spotpy.algorithms.dds):
    a stochastic search over the parameter bounds, not data. Candidate i perturbs each parameter with
    probability 1 - ln(i)/ln(m) (at least one) by N(0, r (high - low)), reflected at the bounds."""

    def __init__(self, lo, hi, m, seed, r=0.2):
        self.lo, self.hi, self.m, self.r = np.asarray(lo, float), np.asarray(hi, float), int(m), float(r)
        self.rng = np.random.default_rng(seed)

    def draw(self, x_best, i):
        lo, hi, k = self.lo, self.hi, len(self.lo)
        sel = self.rng.random(k) < 1.0 - np.log(i) / np.log(self.m)
        if not sel.any():
            sel[self.rng.integers(k)] = True
        x = np.array(x_best, float)
        x[sel] += self.r * (hi - lo)[sel] * self.rng.standard_normal(sel.sum())
        low, high = x < lo, x > hi
        x[low] = lo[low] + (lo[low] - x[low])
        x[low & (x > hi)] = lo[low & (x > hi)]
        x[high] = hi[high] - (x[high] - hi[high])
        x[high & (x < lo)] = hi[high & (x < lo)]
        return x
