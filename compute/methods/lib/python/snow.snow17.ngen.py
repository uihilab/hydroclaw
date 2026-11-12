# HydroClaw library script: snow.snow17 run in the NextGen framework (capability snow.melt_model).
# SNOW-17 (Anderson 1973, 2006) is the NOAA-OWP Fortran BMI module (github.com/NOAA-OWP/snow17,
# /dmod/shared_libs/libsnow17bmi.so) run by ngen 0.3.0 inside the CIROH NextGen In A Box image
# (awiciroh/ciroh-ngen-image, pinned by digest in the library entry). One catchment or point, one zone.
#
# Inputs: file = CSV with a date column, precipitation (depth per time step) and air temperature
# (mean over the step). Columns are found by variable id with an optional unit suffix
# (precipitation_mm, air_temperature_c) or by common station names (prcp, precip, tavg, tmean);
# give precipitation_column / air_temperature_column to choose one. A column without a unit suffix
# is taken as mm and degC. Optional observed SWE: input 'observed', or a snow_water_equivalent
# (swe, wteq) column in file; when present the result reports RMSE, bias, NSE and per water year
# the peak SWE, its date and the melt-out date (first day after the peak with SWE <= melt_out_mm).
# Params: latitude (deg N; SNOW-17 uses it for the seasonal melt-factor curve north of 54 N) and
# elevation (m; sets the surface pressure in the rain-on-snow energy balance) are required.
# longitude (geometry only), start, end, melt_out_mm (1), year_start_month (10).
#
# SNOW-17 parameters (lower-case SNOW-17 names). Defaults are the parameters published with the
# snow17 repository's test case (test_cases/ex1, file snow17_params.HHWM8.txt, lower band HHWM8IL,
# South Fork Flathead River, MT; Mendoza et al. 2017), except where stated:
#   scf    1.0       snowfall gauge-catch correction (Anderson 2006 eq. 1); 1.0 = no correction.
#                    The test case's 2.15 is a basin calibration and is not used as a default.
#   mfmax  0.930472  maximum melt factor, 21 June (mm degC-1 6h-1)
#   mfmin  0.137     minimum melt factor, 21 December (mm degC-1 6h-1)
#   uadj   0.003103  average wind function during rain-on-snow (mm mb-1 6h-1)
#   si     1515      mean areal SWE above which cover is always 100 % (mm)
#   nmf    0.15      maximum negative melt factor (mm degC-1 6h-1)
#   tipm   0.2       antecedent temperature index parameter (0.01-1)
#   mbase  0.0       base temperature for non-rain melt (degC; Anderson 2006: normally 0)
#   plwhc  0.03      liquid water holding capacity (fraction, at most 0.4)
#   daygm  0.3       melt at the snow-soil interface (mm d-1)
#   pxtemp           rain-snow threshold (degC) = the capability's threshold_temp unless given
#   adc              11 areal depletion curve ordinates at 0, 0.1, ..., 1.0 of Ai; default the test
#                    case curve. Anderson (2006): not needed at a point; give 1.0 at all 11 there.
# Capability params: melt_factor (mm degC-1 d-1), when given without mfmax/mfmin, sets
# mfmax = mfmin = melt_factor / 4 (no seasonal variation). elevation_layers is not available: the
# ngen BMI sets forcing for one zone only (bmi_snow17.f90 set_value fills element 1), so one zone runs
# and the result says so. No calibration is done here; the parameters are used as given.
#
# Time step. SNOW-17 advances model_timestep seconds per BMI update. ngen must call update() once
# per step: the BMI's update_until runs to the end of the period, so a layer step that differs from
# model_timestep would run the whole period in the first call. The script runs SNOW-17 at the
# forcing's own step: daily data at 86400 s (as the repository's daily test case), sub-daily data at
# their regular step (whole hours dividing 24 h). Nothing is disaggregated: the depth per step
# becomes a rate (mm s-1 = mm / step seconds), which SNOW-17 multiplies back by the step. Daily SWE
# is the value at the end of each day; days without every step are dropped. Gaps inside the period
# stop the run; incomplete rows at the ends are trimmed. The run starts with no snow (cold start).
#
# ngen setup written to <step output>/ngen and mounted at /work: config/hydrofabric.gpkg (layers
# divides: cat-1 -> nex-1, nexus: nex-1 -> wb-0, the hydrofabric's outlet id (ngen fails on an empty
# toid); a 0.01-degree square at the site, not read by SNOW-17), forcings/forcings.nc (NetCDF provider: the CSV provider assumes hourly rows),
# config/snow17-cat-1.namelist.input and config/snow17_params.txt (SNOW17_CONTROL namelist and
# parameter file as in the repository), config/realization.json (bmi_fortran formulation, inputs
# precip and tair, output sneqv), partitions_1.json. The image's entry script runs it in its auto
# mode (/work auto 1), i.e. mpirun -n 1 ngen-parallel. ngen 0.3.0 pairs layer time steps with layer
# ids before sorting the ids (NGen.cpp), so the catchments' layer 0 takes the step declared for
# layer 1; the realization declares an empty layer 1 with the model step, and the script checks
# that ngen's output rows are one model step apart. sneqv leaves the BMI in metres although its
# metadata says mm (ngen output x 1000 equals the repository test case output to 0.001 mm).
import json
import sqlite3
import struct
from pathlib import Path

import netCDF4
import numpy as np
import pandas as pd

IMAGE = __IMAGE__
p = inputs()

ALIASES = {
    'precipitation': ['precip', 'prcp', 'ppt', 'pr'],
    'air_temperature': ['tavg', 'tmean', 'tas', 'temperature', 'temp'],
    'snow_water_equivalent': ['swe', 'wteq', 'snw'],
}
LENGTH_MM = {'mm': 1.0, 'cm': 10.0, 'm': 1000.0, 'in': 25.4, 'inches': 25.4}
TEMP_UNITS = {'c', 'degc', 'f', 'degf', 'k'}
DEFAULTS = {'mfmax': 0.930472, 'mfmin': 0.137, 'uadj': 0.003103, 'si': 1515.0, 'nmf': 0.15,
            'tipm': 0.2, 'mbase': 0.0, 'plwhc': 0.03, 'daygm': 0.3}
ADC_TEST_CASE = [0.05, 0.09, 0.16, 0.31, 0.54, 0.74, 0.84, 0.89, 0.93, 0.97, 1.0]
SOURCE = 'snow17 repository test case ex1 (snow17_params.HHWM8.txt, band HHWM8IL)'


def table(key):
    path = p.get(key)
    if not path:
        fail(f"input '{key}' is missing; this method reads it")
    d = pd.read_csv(path)
    dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
    if dc is None:
        fail(f"input '{key}' has no date column")
    t = pd.to_datetime(d[dc].astype(str), errors='coerce', utc=True).dt.tz_localize(None)
    d = d.assign(**{dc: t}).dropna(subset=[dc]).drop_duplicates(dc).set_index(dc).sort_index()
    d.index.name = 'date'
    return d


def column(d, var, key='file', required=True):
    names = [var] + ALIASES.get(var, [])
    known = TEMP_UNITS if var == 'air_temperature' else set(LENGTH_MM)
    cols = [str(c) for c in d.columns]
    pick, unit = None, ''
    given = p.get(f'{var}_column')
    if given:
        if given not in cols:
            fail(f"input '{key}' has no column '{given}'")
        pick = given
        unit = next((given.lower()[len(n) + 1:] for n in names if given.lower().startswith(n + '_') and given.lower()[len(n) + 1:] in known), '')
    else:
        for n in names:
            exact = [c for c in cols if c.lower() == n]
            if exact:
                pick = exact[0]
                break
            suff = [c for c in cols if c.lower().startswith(n + '_') and c.lower()[len(n) + 1:] in known]
            if len(suff) == 1:
                pick, unit = suff[0], suff[0].lower()[len(n) + 1:]
                break
    if pick is None:
        if not required:
            return None, None
        fail(f"input '{key}' has no {var} column (columns: {', '.join(cols)}); give {var}_column")
    v = pd.to_numeric(d[pick], errors='coerce')
    if var == 'air_temperature':
        if unit in ('f', 'degf'):
            v = (v - 32) * 5 / 9
        elif unit == 'k':
            v = v - 273.15
    elif unit:
        v = v * LENGTH_MM[unit]
    return v, pick


def number(*keys):
    for k in keys:
        if p.get(k) is not None and p.get(k) != '':
            return float(p[k]), k
    return None, None


# ---- forcing on a regular time step ----
d = table('file')
if p.get('start'):
    d = d[d.index >= pd.Timestamp(p['start'])]
if p.get('end'):
    d = d[d.index < pd.Timestamp(p['end']) + pd.Timedelta(days=1)]
if len(d) < 2:
    fail('the forcing has fewer than two time steps in the period')
pr, pc = column(d, 'precipitation')
ta, tc = column(d, 'air_temperature')
step = pd.Series(d.index).diff().dropna().mode().iloc[0]
dt = int(step.total_seconds())
if dt <= 0 or dt % 3600 or 86400 % dt:
    fail(f'the forcing step is {step}; SNOW-17 here needs whole hours that divide 24 h (1, 2, 3, 4, 6, 8, 12 or 24 h)')
grid = pd.date_range(d.index[0], d.index[-1], freq=f'{dt}s')
off = d.index.difference(grid)
if len(off):
    fail(f'{len(off)} rows are off the {dt // 3600}-hour grid starting {grid[0]} (first: {off[0]}); resample the forcing first')
pr, ta = pr.reindex(grid), ta.reindex(grid)
ok = pr.notna() & ta.notna()
if not ok.any():
    fail('no time step has both precipitation and air temperature')
first, last = ok.idxmax(), ok[::-1].idxmax()
pr, ta, ok = pr.loc[first:last], ta.loc[first:last], ok.loc[first:last]
if not ok.all():
    miss = ok[~ok].index
    fail(f'{len(miss)} time steps between {first} and {last} lack precipitation or air temperature '
         f'(first: {", ".join(str(x) for x in miss[:5])}); fill or shorten the period first')
if (pr < 0).any():
    fail(f'negative precipitation on {(pr < 0).sum()} steps (first {pr[pr < 0].index[0]})')
idx = pr.index

# ---- parameters ----
lat, _ = number('latitude', 'lat')
elev, _ = number('elevation', 'elevation_m', 'elev')
if lat is None or elev is None:
    fail('latitude (deg N) and elevation (m) of the catchment or site are required')
if not -90 <= lat <= 90:
    fail(f'latitude {lat} is outside -90..90')
lon, _ = number('longitude', 'lon')
params, sources = {}, {}
for k, v in DEFAULTS.items():
    g, _ = number(k)
    params[k], sources[k] = (g, 'given') if g is not None else (v, SOURCE)
mf, _ = number('melt_factor')
if mf is not None and number('mfmax')[0] is None and number('mfmin')[0] is None:
    params['mfmax'] = params['mfmin'] = mf / 4.0
    sources['mfmax'] = sources['mfmin'] = f'melt_factor {mf} mm degC-1 d-1 / 4 (per 6 h), no seasonal variation'
g, _ = number('scf')
params['scf'], sources['scf'] = (g, 'given') if g is not None else (1.0, 'no gauge-catch correction (Anderson 2006 eq. 1)')
g, _ = number('pxtemp')
t0, _ = number('threshold_temp')
if g is not None:
    params['pxtemp'], sources['pxtemp'] = g, 'given'
elif t0 is not None:
    params['pxtemp'], sources['pxtemp'] = t0, 'capability parameter threshold_temp'
else:
    fail('give pxtemp or threshold_temp (rain-snow threshold, degC)')
adc = p.get('adc')
if adc is None:
    adc, sources['adc'] = ADC_TEST_CASE, SOURCE
else:
    adc = [float(x) for x in (adc.split(',') if isinstance(adc, str) else adc)]
    sources['adc'] = 'given'
if len(adc) != 11 or any(not 0 <= a <= 1 for a in adc) or any(b < a for a, b in zip(adc, adc[1:])):
    fail(f'adc must be 11 non-decreasing values in 0..1, got {adc}')
if not 0 < params['tipm'] <= 1:
    fail(f"tipm {params['tipm']} is outside (0, 1]")
if not 0 <= params['plwhc'] <= 0.4:
    fail(f"plwhc {params['plwhc']} is outside 0..0.4")
if params['mfmax'] < params['mfmin']:
    fail(f"mfmax {params['mfmax']} is below mfmin {params['mfmin']}")
if params['scf'] <= 0:
    fail(f"scf {params['scf']} must be positive")
area, _ = number('area_km2', 'area')
area = area if area is not None else 1.0

# ---- ngen inputs ----
work = Path(out('ngen')).resolve()
for sub in ('config', 'forcings', 'outputs'):
    (work / sub).mkdir(parents=True, exist_ok=True)
(work / 'outputs' / 'cat-1.csv').unlink(missing_ok=True)

x0 = lon if lon is not None else 0.0
ring = [(x0 - 0.005, lat - 0.005), (x0 + 0.005, lat - 0.005), (x0 + 0.005, lat + 0.005), (x0 - 0.005, lat + 0.005), (x0 - 0.005, lat - 0.005)]


def gp(wkb, xs, ys):
    # GeoPackage binary: magic, version 0, flags (little endian, envelope [minx, maxx, miny, maxy]), srs 4326
    return b'GP' + bytes([0, 3]) + struct.pack('<i4d', 4326, min(xs), max(xs), min(ys), max(ys)) + wkb


poly = struct.pack('<BIII', 1, 3, 1, len(ring)) + b''.join(struct.pack('<2d', *c) for c in ring)
point = struct.pack('<BI2d', 1, 1, x0, lat - 0.005)
gpkg = work / 'config' / 'hydrofabric.gpkg'
gpkg.unlink(missing_ok=True)
db = sqlite3.connect(gpkg)
db.executescript("""
PRAGMA application_id = 1196444487;
PRAGMA user_version = 10400;
CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL,
  organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE,
  description TEXT DEFAULT '', last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER);
CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL,
  srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, PRIMARY KEY (table_name, column_name));
CREATE TABLE divides (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom POLYGON, divide_id TEXT, toid TEXT, areasqkm REAL);
CREATE TABLE nexus (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom POINT, id TEXT, toid TEXT);
""")
db.executemany('INSERT INTO gpkg_spatial_ref_sys VALUES (?, ?, ?, ?, ?, ?)', [
    ('Undefined cartesian SRS', -1, 'NONE', -1, 'undefined', None),
    ('Undefined geographic SRS', 0, 'NONE', 0, 'undefined', None),
    ('WGS 84', 4326, 'EPSG', 4326, 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],'
     'PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]', None)])
xs, ys = [c[0] for c in ring], [c[1] for c in ring]
for name, gtype in (('divides', 'POLYGON'), ('nexus', 'POINT')):
    db.execute('INSERT INTO gpkg_contents (table_name, data_type, identifier, min_x, min_y, max_x, max_y, srs_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
               (name, 'features', name, min(xs), min(ys), max(xs), max(ys), 4326))
    db.execute('INSERT INTO gpkg_geometry_columns VALUES (?, ?, ?, ?, ?, ?)', (name, 'geom', gtype, 4326, 0, 0))
db.execute('INSERT INTO divides (geom, divide_id, toid, areasqkm) VALUES (?, ?, ?, ?)', (gp(poly, xs, ys), 'cat-1', 'nex-1', area))
db.execute('INSERT INTO nexus (geom, id, toid) VALUES (?, ?, ?)', (gp(point, [x0], [lat - 0.005]), 'nex-1', 'wb-0'))
db.commit()
db.close()

secs = np.asarray((idx - pd.Timestamp('1970-01-01')).total_seconds(), dtype='float64')
nc = netCDF4.Dataset(work / 'forcings' / 'forcings.nc', 'w', format='NETCDF4')
nc.createDimension('catchment-id', 1)
nc.createDimension('time', len(idx))
ids = nc.createVariable('ids', str, ('catchment-id',))
ids[0] = 'cat-1'
tv = nc.createVariable('Time', 'f8', ('catchment-id', 'time'))
tv.units, tv.epoch_start = 's', '01/01/1970 00:00:00'
tv[0, :] = secs
pv = nc.createVariable('precip', 'f8', ('catchment-id', 'time'))
pv.units = 'mm/s'
pv[0, :] = pr.to_numpy(dtype='float64') / dt
av = nc.createVariable('tair', 'f8', ('catchment-id', 'time'))
av.units = 'degC'
av[0, :] = ta.to_numpy(dtype='float64')
nc.close()

with open(work / 'config' / 'snow17_params.txt', 'w', newline='\n') as fh:
    fh.write(f'hru_id cat-1\nhru_area {area}\nlatitude {lat}\nelev {elev}\n')
    for k in ('scf', 'mfmax', 'mfmin', 'uadj', 'si', 'pxtemp', 'nmf', 'tipm', 'mbase', 'plwhc', 'daygm'):
        fh.write(f'{k} {params[k]}\n')
    for i, a in enumerate(adc, 1):
        fh.write(f'adc{i} {a}\n')
with open(work / 'config' / 'snow17-cat-1.namelist.input', 'w', newline='\n') as fh:
    fh.write(f"""&SNOW17_CONTROL
main_id             = "cat-1"
n_hrus              = 1
forcing_root        = "./forcings/not_read."
output_root         = "./outputs/snow17."
snow17_param_file   = "./config/snow17_params.txt"
output_hrus         = 0
start_datehr        = {idx[0]:%Y%m%d%H}
end_datehr          = {idx[-1]:%Y%m%d%H}
model_timestep      = {dt}
warm_start_run      = 0
write_states        = 0
snow_state_in_root  = "./state."
snow_state_out_root = "./state."
/
""")
realization = {
    'global': {
        'formulations': [{'name': 'bmi_fortran', 'params': {
            'model_type_name': 'bmi_fortran_snow17',
            'library_file': '/dmod/shared_libs/libsnow17bmi.so',
            'init_config': './config/snow17-cat-1.namelist.input',
            'allow_exceed_end_time': True,
            'main_output_variable': 'sneqv',
            'uses_forcing_file': False,
            'output_variables': ['sneqv', 'raim', 'precip', 'tair']}}],
        'forcing': {'path': './forcings/forcings.nc', 'provider': 'NetCDF'}},
    'time': {'start_time': f'{idx[0]:%Y-%m-%d %H:%M:%S}', 'end_time': f'{idx[-1]:%Y-%m-%d %H:%M:%S}', 'output_interval': dt},
    'layers': [{'name': 'step for layer 0 (ngen 0.3.0 order)', 'id': 1, 'type': 'surface', 'time_step': dt, 'time_step_units': 's'}],
    'output_root': './outputs/'}
(work / 'config' / 'realization.json').write_text(json.dumps(realization, indent=2), encoding='utf-8')
(work / 'partitions_1.json').write_text(json.dumps({'partitions': [{'id': 0, 'cat-ids': ['cat-1'], 'nex-ids': ['nex-1'], 'remote-connections': []}]}), encoding='utf-8')

# ---- run ----
emit(type='progress', message=f'SNOW-17 in ngen: {len(idx)} steps of {dt // 3600} h from {idx[0]:%Y-%m-%d}')
run_container(IMAGE, ['/work', 'auto', '1'], workdir=str(work))
res_path = work / 'outputs' / 'cat-1.csv'
if not res_path.is_file():
    fail(f'ngen wrote no catchment output ({res_path}); see {work / "container.log"}')
res = pd.read_csv(res_path)
res.columns = [str(c).strip() for c in res.columns]
t = pd.to_datetime(res['Time'])
if len(res) != len(idx) or t.iloc[0] != idx[0] or not (t.diff().dropna() == pd.Timedelta(seconds=dt)).all():
    fail(f'ngen output has {len(res)} rows from {t.iloc[0]} with steps {sorted(set(t.diff().dropna().astype(str)))[:3]}; '
         f'expected {len(idx)} rows {dt} s apart from {idx[0]} (the layer step did not reach the catchment)')
swe = pd.Series(res['sneqv'].to_numpy(dtype='float64') * 1000.0, index=t)
day = (t + pd.Timedelta(seconds=dt - 1)).dt.normalize()
per_day = int(86400 // dt)
g = pd.Series(swe.to_numpy(), index=day.to_numpy()).groupby(level=0)
daily = g.last()[g.count() == per_day]
daily.index.name = 'date'
swe_path = out('snow17_swe.csv')
daily.rename('snow_water_equivalent').round(3).to_frame().to_csv(swe_path, date_format='%Y-%m-%d')
rain_melt_mm = float((res['raim'].to_numpy(dtype='float64') * dt).sum())

# ---- observed SWE ----
obs, oc = None, None
if p.get('observed'):
    obs, oc = column(table('observed'), 'snow_water_equivalent', 'observed')
else:
    obs, oc = column(d, 'snow_water_equivalent', required=False)
evaluation = None
if obs is not None:
    obs = obs.groupby(obs.index.normalize()).last()
    both = pd.concat([daily.rename('sim'), obs.rename('obs')], axis=1).dropna()
    if len(both) < 10:
        fail(f'observed SWE ({oc}) overlaps the simulation on {len(both)} days only')
    err = both.sim - both.obs
    thr = number('melt_out_mm')[0]
    thr = 1.0 if thr is None else thr
    m0 = int(p.get('year_start_month') or 10)
    wy = [x.year + (1 if x.month >= m0 and m0 > 1 else 0) for x in both.index]
    seasons = []
    for y, s in both.groupby(wy):
        row = {'water_year': int(y), 'days': int(len(s))}
        for k in ('obs', 'sim'):
            pk = s[k].idxmax()
            after = s[k].loc[pk:]
            gone = after[after <= thr]
            row[f'peak_{k}_mm'] = round(float(s[k].max()), 1)
            row[f'peak_{k}_date'] = f'{pk:%Y-%m-%d}'
            row[f'melt_out_{k}'] = f'{gone.index[0]:%Y-%m-%d}' if len(gone) else None
        if row['melt_out_obs'] and row['melt_out_sim']:
            row['melt_out_shift_days'] = int((pd.Timestamp(row['melt_out_sim']) - pd.Timestamp(row['melt_out_obs'])).days)
        seasons.append(row)
    evaluation = {'observed_column': oc, 'days': int(len(both)), 'rmse_mm': round(float(np.sqrt((err ** 2).mean())), 1),
                  'bias_mm': round(float(err.mean()), 1),
                  'nse': round(float(1 - (err ** 2).sum() / ((both.obs - both.obs.mean()) ** 2).sum()), 3),
                  'melt_out_threshold_mm': thr, 'water_years': seasons}

record = {
    'model': 'SNOW-17 (Anderson 2006), NOAA-OWP snow17 BMI in ngen 0.3.0',
    'image': IMAGE, 'time_step_s': dt, 'start': f'{idx[0]:%Y-%m-%d %H:%M}', 'end': f'{idx[-1]:%Y-%m-%d %H:%M}',
    'latitude': lat, 'elevation_m': elev, 'zones': 1,
    'elevation_layers': {'requested': p.get('elevation_layers'), 'used': 1, 'why': 'the ngen BMI sets forcing for one zone only'},
    'parameters': {**params, 'adc': adc}, 'sources': sources,
    'initial_state': 'cold start, no snow', 'columns_used': [pc, tc],
    'ngen': {'inputs': str(work), 'realization': str(work / 'config' / 'realization.json'), 'output': str(res_path)},
    'evaluation': evaluation}
par_path = out('snow17_parameters.json')
Path(par_path).write_text(json.dumps(record, indent=2, default=str), encoding='utf-8')
complete({'output_file': swe_path, 'outputs': {'parameters': par_path, 'ngen_output': str(res_path)},
          'rows': int(len(daily)), 'time_step_s': dt, 'start': f'{daily.index[0]:%Y-%m-%d}', 'end': f'{daily.index[-1]:%Y-%m-%d}',
          'peak_swe_mm': round(float(daily.max()), 1), 'peak_swe_date': f'{daily.idxmax():%Y-%m-%d}',
          'rain_plus_melt_mm': round(rain_melt_mm, 1), 'precipitation_mm': round(float(pr.sum()), 1),
          'parameters': {**params, 'adc': adc}, 'evaluation': evaluation,
          'function': 'ngen (bmi_fortran) + libsnow17bmi.so (NOAA-OWP/snow17)'})
