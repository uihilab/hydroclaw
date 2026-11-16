# HydroClaw library script: NextGen realization with NOAH-OWP-Modular and CFE (optionally SNOW-17 with
# the PET module) per catchment, in the layout of the NGIAB data preprocessor (capability
# ngen.realization, method realization.ngiab_cfe_noahowp):
#   <out>/ngiab/config/realization.json, config/troute.yaml, config/<hydrofabric>.gpkg,
#   config/cat_config/CFE/cat-*.ini, config/cat_config/NOAH-OWP-M/cat-*.input,
#   (snow17) config/cat_config/SNOW17/cat-*.namelist.input + cat-*_params.txt, config/cat_config/PET/cat-*.ini,
#   forcings/forcings.nc (NetCDF provider: ids, Time (s since 1970), AORC variables per catchment).
# The module configuration follows the NGIAB data preprocessor templates (CIROH-UA/NGIAB_data_preprocess,
# data_processing/create_realization.py and its cfe, noah-owp-modular and t-route templates); the soil,
# groundwater and vegetation parameters come from the hydrofabric divide-attributes, by the same column
# mapping. Template constants (CFE soil depth 2 m, alpha_fc 0.33, K_nash 0.03, K_lf 0.01, initial
# storages, NOAH-OWP-Modular physics options) are the templates' values and are listed in the result.
#
# Inputs: hydrofabric = subset GeoPackage (fetch.hydrofabric); forcing = AORC gridded NetCDF over the
# subset (fetch.forcing.aorc, aggregate none). Params: start, end, time_step_s (3600), formulations
# (noah_owp_modular, cfe), snow (auto | snow17 | none; auto adds SNOW-17 when snowfall, precipitation
# at air temperature <= rain_snow_threshold_c, is above snow_fraction_min of the basin precipitation),
# rain_snow_threshold_c (0), snow_fraction_min (0.15), routing (true). The forcing is averaged over each
# divide with exact cell-area weights (cell polygons intersected with the divide in the hydrofabric CRS);
# cells masked in the forcing are left out and the weights renormalised; a divide with no forcing cell
# stops the step.
import json
import shutil
from pathlib import Path

import geopandas as gpd
import netCDF4
import numpy as np
import pandas as pd
import pyogrio
import xarray as xr
from shapely import box
from hydroclaw import inputs, out, emit, complete, fail

p = inputs()


def need(k):
    v = p.get(k)
    if not v or not Path(str(v)).exists():
        fail(f"input '{k}' is missing or not a file: {v}")
    return Path(str(v))


hf, fpath = need('hydrofabric'), need('forcing')
dt = int(p.get('time_step_s') or 3600)
if dt != 3600:
    fail(f'time_step_s {dt}: the AORC forcing is hourly; the realization runs at 3600 s')
forms = [str(x).lower() for x in (p.get('formulations') or ['noah_owp_modular', 'cfe'])]
if 'cfe' not in forms:
    fail(f'formulations {forms}: this method builds CFE-based realizations (CFE with NOAH-OWP-Modular or SNOW-17)')
snow = str(p.get('snow') or 'auto').lower()
if snow not in ('auto', 'snow17', 'none'):
    fail(f"snow must be auto, snow17 or none, got '{snow}'")
thr = float(p.get('rain_snow_threshold_c') if p.get('rain_snow_threshold_c') not in (None, '') else 0.0)
fmin = float(p.get('snow_fraction_min') if p.get('snow_fraction_min') not in (None, '') else 0.15)

layers = [x[0] for x in pyogrio.list_layers(hf)]
for t in ('divides', 'nexus', 'divide-attributes', 'flowpath-attributes'):
    if t not in layers:
        fail(f'the hydrofabric {hf.name} has no {t} layer (layers: {layers})')
div = gpd.read_file(hf, layer='divides').sort_values('divide_id').reset_index(drop=True)
att = pyogrio.read_dataframe(hf, layer='divide-attributes', read_geometry=False).set_index('divide_id')
miss = sorted(set(div.divide_id) - set(att.index))
if miss:
    fail(f'{len(miss)} divides have no divide-attributes row (first {miss[:5]})')
att = att.loc[div.divide_id]
COL = {'b': 'mode.bexp_soil_layers_stag=2', 'satdk': 'geom_mean.dksat_soil_layers_stag=2',
       'satpsi': 'geom_mean.psisat_soil_layers_stag=2', 'slop': 'mean.slope_1km', 'smcmax': 'mean.smcmax_soil_layers_stag=2',
       'wltsmc': 'mean.smcwlt_soil_layers_stag=2', 'refkdt': 'mean.refkdt', 'Cgw': 'mean.Coeff', 'expon': 'mode.Expon',
       'Zmax': 'mean.Zmax', 'isltyp': 'mode.ISLTYP', 'ivgtyp': 'mode.IVGTYP', 'slope': 'mean.slope',
       'aspect': 'circ_mean.aspect', 'elevation': 'mean.elevation'}
absent = [c for c in COL.values() if c not in att.columns]
if absent:
    fail(f'divide-attributes lacks {absent}; columns: {list(att.columns)}')
nan = att[list(COL.values())].isna().any(axis=1)
if nan.any():
    fail(f'{int(nan.sum())} divides have missing model attributes (first {list(att.index[nan][:5])})')
cen = div.to_crs(4326).geometry.representative_point()
lat, lon = cen.y.to_numpy(), cen.x.to_numpy()
# v2.2 mean.elevation is in cm (NGIAB data preprocessor divides it by 100)
elev_m = att[COL['elevation']].to_numpy(dtype=float) / 100.0

# ---- forcing: exact-area weights per divide ----
ds = xr.open_dataset(fpath)
need_vars = ['precipitation', 'air_temperature', 'specific_humidity', 'shortwave_radiation', 'longwave_radiation',
             'eastward_wind', 'northward_wind', 'air_pressure']
mv = [v for v in need_vars if v not in ds]
if mv:
    fail(f'the forcing lacks {mv}; fetch AORC with these variables (aggregate none)')
la = 'lat' if 'lat' in ds.coords else 'latitude'
lo = 'lon' if 'lon' in ds.coords else 'longitude'
t0 = pd.Timestamp(p['start']) if p.get('start') else pd.Timestamp(ds.time.values[0])
t1 = pd.Timestamp(p['end']) if p.get('end') else pd.Timestamp(ds.time.values[-1])
ds = ds.sel(time=slice(t0, t1 + pd.Timedelta(hours=23, minutes=59) if len(str(p.get('end') or '')) <= 10 else t1))
if ds.sizes['time'] < 2:
    fail(f'the forcing has {ds.sizes["time"]} hourly steps in {t0}..{t1}')
times = pd.DatetimeIndex(ds.time.values)
if not (pd.Series(times).diff().dropna() == pd.Timedelta(hours=1)).all():
    fail('the forcing time axis is not continuous hourly over the period')
yv, xv = ds[la].values, ds[lo].values
dy, dx = float(np.abs(np.diff(yv)).mean()), float(np.abs(np.diff(xv)).mean())
yy, xx = np.meshgrid(yv, xv, indexing='ij')
cells = gpd.GeoSeries([box(x - dx / 2, y - dy / 2, x + dx / 2, y + dy / 2) for y, x in zip(yy.ravel(), xx.ravel())], crs=4326).to_crs(div.crs)
valid = ~np.isnan(ds['precipitation'].isel(time=0).values.ravel())
W = np.zeros((len(div), yy.size))
for i, g in enumerate(div.geometry):
    for j in cells.sindex.query(g, predicate='intersects'):
        W[i, j] = cells.iloc[j].intersection(g).area
W[:, ~valid] = 0.0
cov = W.sum(axis=1)
if (cov <= 0).any():
    bad = list(div.divide_id[cov <= 0][:5])
    fail(f'divides {bad} overlap no unmasked forcing cell; fetch the AORC forcing by bbox (no basin mask) for the subset')
W /= cov[:, None]
emit(type='progress', message=f'{len(div)} divides x {yy.size} AORC cells, {len(times)} hourly steps')


def per_cat(v):
    a = np.nan_to_num(ds[v].transpose('time', la, lo).values.reshape(len(times), -1))
    return (W @ a.T)  # (catchment, time)


P = per_cat('precipitation')                 # mm per hour
T = per_cat('air_temperature')               # degC
if np.isnan(P).any() or np.isnan(T).any():
    fail('the forcing has gaps over the subset')
frac = float(P[T <= thr].sum() / P.sum()) if P.sum() > 0 else 0.0
use_snow = snow == 'snow17' or (snow == 'auto' and frac > fmin)

work = Path(out('ngiab')).resolve()
if work.exists():
    shutil.rmtree(work)
cfg, cc = work / 'config', work / 'config' / 'cat_config'
for d in (cfg, work / 'forcings', work / 'outputs' / 'ngen', work / 'outputs' / 'troute'):
    d.mkdir(parents=True, exist_ok=True)
gpkg = cfg / hf.name
shutil.copy2(hf, gpkg)

ids = list(div.divide_id)
nc = netCDF4.Dataset(work / 'forcings' / 'forcings.nc', 'w', format='NETCDF4')
nc.createDimension('catchment-id', len(ids))
nc.createDimension('time', len(times))
iv = nc.createVariable('ids', str, ('catchment-id',))
for i, c in enumerate(ids):
    iv[i] = c
tv = nc.createVariable('Time', 'f8', ('catchment-id', 'time'))
tv.units, tv.epoch_start = 's', '01/01/1970 00:00:00'
tv[:, :] = np.tile((times - pd.Timestamp('1970-01-01')).total_seconds().to_numpy(), (len(ids), 1))
VARS = {'APCP_surface': (P / 3600.0, 'kg m-2 s-1'), 'precip_rate': (P / 3600.0, 'mm s-1'), 'TMP_2maboveground': (T + 273.15, 'K'),
        'TMP_2maboveground_degC': (T, 'degC'), 'SPFH_2maboveground': (per_cat('specific_humidity'), 'kg kg-1'),
        'DSWRF_surface': (per_cat('shortwave_radiation'), 'W m-2'), 'DLWRF_surface': (per_cat('longwave_radiation'), 'W m-2'),
        'UGRD_10maboveground': (per_cat('eastward_wind'), 'm s-1'), 'VGRD_10maboveground': (per_cat('northward_wind'), 'm s-1'),
        'PRES_surface': (per_cat('air_pressure'), 'Pa')}
for k, (a, u) in VARS.items():
    v = nc.createVariable(k, 'f8', ('catchment-id', 'time'))
    v.units = u
    v[:, :] = a
nc.close()

# ---- per-catchment module configs (NGIAB templates) ----
start_s, end_s = times[0], times[-1]
for d in ('CFE', 'NOAH-OWP-M') + (('SNOW17', 'PET') if use_snow else ()):
    (cc / d).mkdir(parents=True, exist_ok=True)
SNOW17 = {'scf': 1.0, 'mfmax': 0.930472, 'mfmin': 0.137, 'uadj': 0.003103, 'si': 1515.0, 'pxtemp': thr, 'nmf': 0.15,
          'tipm': 0.2, 'mbase': 0.0, 'plwhc': 0.03, 'daygm': 0.3}
ADC = [0.05, 0.09, 0.16, 0.31, 0.54, 0.74, 0.84, 0.89, 0.93, 0.97, 1.0]
for i, c in enumerate(ids):
    a = att.loc[c]
    (cc / 'CFE' / f'{c}.ini').write_text('\n'.join([
        'forcing_file=BMI', 'surface_water_partitioning_scheme=Schaake', 'surface_runoff_scheme=GIUH', 'debug=0',
        'num_timesteps=1', 'is_sft_coupled=0',
        f"soil_params.b={a[COL['b']]}[]", f"soil_params.satdk={a[COL['satdk']]}[m s-1]", f"soil_params.satpsi={a[COL['satpsi']]}[m]",
        f"soil_params.slop={a[COL['slop']]}[m/m]", f"soil_params.smcmax={a[COL['smcmax']]}[m/m]", f"soil_params.wltsmc={a[COL['wltsmc']]}[m/m]",
        'soil_params.D=2.0[m]', f"refkdt={a[COL['refkdt']]}[]", f"max_gw_storage={a[COL['Zmax']] / 1000.0}[m]",
        f"Cgw={a[COL['Cgw']]}[m h-1]", f"expon={a[COL['expon']]}[]", 'gw_storage=50%', 'alpha_fc=0.33', 'soil_storage=5%',
        'K_nash_subsurface=0.03[]', 'K_lf=0.01[]', 'nash_storage_subsurface=0.0,0.0', 'giuh_ordinates=1.00,0.00', '']), encoding='utf-8')
    (cc / 'NOAH-OWP-M' / f'{c}.input').write_text(f"""&timing
  dt                 = {dt}.0
  startdate          = "{start_s:%Y%m%d%H%M}"
  enddate            = "{end_s:%Y%m%d%H%M}"
  forcing_filename   = "."
  output_filename    = "out_{c}.csv"
/
&parameters
  parameter_dir      = "/ngen/ngen/extern/noah-owp-modular/noah-owp-modular/parameters/"
  general_table      = "GENPARM.TBL"
  soil_table         = "SOILPARM.TBL"
  noahowp_table      = "MPTABLE.TBL"
  soil_class_name    = "STAS"
  veg_class_name     = "MODIFIED_IGBP_MODIS_NOAH"
/
&location
  lat                = {lat[i]:.6f}
  lon                = {lon[i]:.6f}
  terrain_slope      = {a[COL['slope']]}
  azimuth            = {a[COL['aspect']]}
/
&forcing
  ZREF               = 10.0
  rain_snow_thresh   = 1.0
/
&model_options
  precip_phase_option               = 6
  snow_albedo_option                = 1
  dynamic_veg_option                = 4
  runoff_option                     = 3
  drainage_option                   = 8
  frozen_soil_option                = 1
  dynamic_vic_option                = 1
  radiative_transfer_option         = 3
  sfc_drag_coeff_option             = 1
  canopy_stom_resist_option         = 1
  crop_model_option                 = 0
  snowsoil_temp_time_option         = 3
  soil_temp_boundary_option         = 2
  supercooled_water_option          = 1
  stomatal_resistance_option        = 1
  evap_srfc_resistance_option       = 4
  subsurface_option                 = 2
/
&structure
 isltyp           = {int(a[COL['isltyp']])}
 nsoil            = 4
 nsnow            = 3
 nveg             = 20
 vegtyp           = {int(a[COL['ivgtyp']])}
 croptype         = 0
 sfctyp           = 1
 soilcolor        = 4
/
&initial_values
 dzsnso    =  0.0,  0.0,  0.0,  0.1,  0.3,  0.6,  1.0
 sice      =  0.0,  0.0,  0.0,  0.0
 sh2o      =  0.3,  0.3,  0.3,  0.3
 zwt       =  -2.0
/
""", encoding='utf-8')
    if use_snow:
        area = float(div.loc[i, 'areasqkm'])
        lines = [f'hru_id {c}', f'hru_area {area}', f'latitude {lat[i]:.6f}', f'elev {elev_m[i]:.1f}']
        lines += [f'{k} {v}' for k, v in SNOW17.items()] + [f'adc{j} {x}' for j, x in enumerate(ADC, 1)]
        (cc / 'SNOW17' / f'{c}_params.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
        (cc / 'SNOW17' / f'{c}.namelist.input').write_text(f"""&SNOW17_CONTROL
main_id             = "{c}"
n_hrus              = 1
forcing_root        = "./forcings/not_read."
output_root         = "./outputs/ngen/snow17."
snow17_param_file   = "./config/cat_config/SNOW17/{c}_params.txt"
output_hrus         = 0
start_datehr        = {start_s:%Y%m%d%H}
end_datehr          = {end_s:%Y%m%d%H}
model_timestep      = {dt}
warm_start_run      = 0
write_states        = 0
snow_state_in_root  = "./state."
snow_state_out_root = "./state."
/
""", encoding='utf-8')
        (cc / 'PET' / f'{c}.ini').write_text('\n'.join([
            'verbose=0', 'pet_method=5', 'forcing_file=BMI', 'run_unit_tests=0', 'yes_aorc=1', 'yes_wrf=0',
            'wind_speed_measurement_height_m=10.0', 'humidity_measurement_height_m=2.0', 'vegetation_height_m=0.12',
            'zero_plane_displacement_height_m=0.0003', 'momentum_transfer_roughness_length=0.0',
            'heat_transfer_roughness_length_m=0.0', 'surface_longwave_emissivity=1.0', 'surface_shortwave_albedo=0.17',
            'cloud_base_height_known=FALSE', f'latitude_degrees={lat[i]:.6f}', f'longitude_degrees={lon[i]:.6f}',
            f'site_elevation_m={elev_m[i]:.1f}', f'time_step_size_s={dt}', 'num_timesteps=1', 'shortwave_radiation_provided=1', '']),
            encoding='utf-8')

# ---- realization.json ----
SLOTH = {'name': 'bmi_c++', 'params': {'name': 'bmi_c++', 'model_type_name': 'SLOTH', 'main_output_variable': 'z',
         'library_file': '/dmod/shared_libs/libslothmodel.so', 'init_config': '/dev/null', 'allow_exceed_end_time': True,
         'fixed_time_step': False, 'uses_forcing_file': False,
         'model_params': {'sloth_ice_fraction_schaake(1,double,m,node)': 0.0, 'sloth_ice_fraction_xinanjiang(1,double,1,node)': 0.0,
                          'sloth_smp(1,double,1,node)': 0.0}}}
NOAH = {'name': 'bmi_fortran', 'params': {'name': 'bmi_fortran', 'model_type_name': 'NoahOWP', 'main_output_variable': 'QINSUR',
        'library_file': '/dmod/shared_libs/libsurfacebmi.so', 'init_config': './config/cat_config/NOAH-OWP-M/{{id}}.input',
        'allow_exceed_end_time': True, 'fixed_time_step': False, 'uses_forcing_file': False,
        'variables_names_map': {'PRCPNONC': 'precip_rate', 'Q2': 'SPFH_2maboveground', 'SFCTMP': 'TMP_2maboveground',
                                'UU': 'UGRD_10maboveground', 'VV': 'VGRD_10maboveground', 'LWDN': 'DLWRF_surface',
                                'SOLDN': 'DSWRF_surface', 'SFCPRS': 'PRES_surface'}}}
SNOWM = {'name': 'bmi_fortran', 'params': {'name': 'bmi_fortran', 'model_type_name': 'bmi_fortran_snow17', 'main_output_variable': 'raim',
         'library_file': '/dmod/shared_libs/libsnow17bmi.so', 'init_config': './config/cat_config/SNOW17/{{id}}.namelist.input',
         'allow_exceed_end_time': True, 'fixed_time_step': False, 'uses_forcing_file': False,
         'variables_names_map': {'precip': 'precip_rate', 'tair': 'TMP_2maboveground_degC'}}}
PET = {'name': 'bmi_c', 'params': {'name': 'bmi_c', 'model_type_name': 'PET', 'main_output_variable': 'water_potential_evaporation_flux',
       'library_file': '/dmod/shared_libs/libpetbmi.so', 'init_config': './config/cat_config/PET/{{id}}.ini',
       'allow_exceed_end_time': True, 'fixed_time_step': False, 'uses_forcing_file': False, 'registration_function': 'register_bmi_pet',
       'variables_names_map': {'land_surface_radiation~incoming~longwave__energy_flux': 'DLWRF_surface',
                               'land_surface_air__pressure': 'PRES_surface', 'atmosphere_air_water~vapor__relative_saturation': 'SPFH_2maboveground',
                               'land_surface_radiation~incoming~shortwave__energy_flux': 'DSWRF_surface',
                               'land_surface_air__temperature': 'TMP_2maboveground', 'land_surface_wind__x_component_of_velocity': 'UGRD_10maboveground',
                               'land_surface_wind__y_component_of_velocity': 'VGRD_10maboveground'}}}
cfe_map = {'ice_fraction_schaake': 'sloth_ice_fraction_schaake', 'ice_fraction_xinanjiang': 'sloth_ice_fraction_xinanjiang',
           'soil_moisture_profile': 'sloth_smp'}
if use_snow:
    cfe_map.update({'atmosphere_water__liquid_equivalent_precipitation_rate': 'raim', 'water_potential_evaporation_flux': 'water_potential_evaporation_flux'})
    modules = [SLOTH, PET, SNOWM]
else:
    cfe_map.update({'atmosphere_water__liquid_equivalent_precipitation_rate': 'QINSUR', 'water_potential_evaporation_flux': 'EVAPOTRANS'})
    modules = [SLOTH, NOAH]
CFE = {'name': 'bmi_c', 'params': {'name': 'bmi_c', 'model_type_name': 'CFE', 'main_output_variable': 'Q_OUT',
       'library_file': '/dmod/shared_libs/libcfebmi.so', 'init_config': './config/cat_config/CFE/{{id}}.ini',
       'allow_exceed_end_time': True, 'fixed_time_step': False, 'uses_forcing_file': False,
       'registration_function': 'register_bmi_cfe', 'variables_names_map': cfe_map}}
real = {'global': {'formulations': [{'name': 'bmi_multi', 'params': {
            'name': 'bmi_multi', 'model_type_name': ('SNOW17_PET_CFE' if use_snow else 'NoahOWP_CFE'), 'forcing_file': '',
            'init_config': '', 'allow_exceed_end_time': True, 'main_output_variable': 'Q_OUT',
            'modules': modules + [CFE]}}],
            'forcing': {'path': './forcings/forcings.nc', 'provider': 'NetCDF', 'enable_cache': False}},
        'time': {'start_time': f'{start_s:%Y-%m-%d %H:%M:%S}', 'end_time': f'{end_s:%Y-%m-%d %H:%M:%S}', 'output_interval': dt},
        'remotes_enabled': False, 'output_root': './outputs/ngen'}
routing = p.get('routing', True) not in (False, 'false', 'False', 0, '0')
troute = None
if routing:
    real['routing'] = {'t_route_config_file_with_path': './config/troute.yaml'}
    fa_cols = list(pyogrio.read_info(hf, layer='flowpath-attributes')['fields'])
    dxc = next((c for c in ('length_m', 'Length_m') if c in fa_cols), None)
    if dxc is None:
        fail(f'flowpath-attributes has no length_m column (columns {fa_cols})')
    hours = len(times)
    troute = cfg / 'troute.yaml'
    troute.write_text(f"""# t-route configuration (NGIAB data preprocessor template, hydrofabric v2.2)
log_parameters:
  showtiming: true
  log_level: INFO
network_topology_parameters:
  supernetwork_parameters:
    geo_file_path: ./config/{gpkg.name}
    columns:
      key: id
      downstream: toid
      dx: {dxc}
      n: n
      ncc: nCC
      s0: So
      bw: BtmWdth
      waterbody: WaterbodyID
      gages: gage
      tw: TopWdth
      twcc: TopWdthCC
      musk: MusK
      musx: MusX
      cs: ChSlp
      alt: alt
    duplicate_wb_segments: []
  waterbody_parameters:
    break_network_at_waterbodies: false
compute_parameters:
  parallel_compute_method: by-subnetwork-jit-clustered
  compute_kernel: V02-structured
  assume_short_ts: true
  subnetwork_target_size: 10000
  cpu_pool: 1
  restart_parameters:
    start_datetime: "{start_s:%Y-%m-%d %H:%M:%S}"
  forcing_parameters:
    qts_subdivisions: 12
    dt: 300
    qlat_input_folder: ./outputs/ngen/
    qlat_file_pattern_filter: "nex-*"
    nts: {hours * 12}
    max_loop_size: {hours}
  data_assimilation_parameters:
    streamflow_da:
      streamflow_nudging: false
      diffusive_streamflow_nudging: false
    reservoir_da:
      reservoir_persistence_da:
        reservoir_persistence_usgs: false
        reservoir_persistence_usace: false
      reservoir_rfc_da:
        reservoir_rfc_forecasts: false
output_parameters:
  stream_output:
    stream_output_directory: ./outputs/troute/
    stream_output_time: -1
    stream_output_type: '.nc'
    stream_output_internal_frequency: 60
""", encoding='utf-8')
rp = cfg / 'realization.json'
rp.write_text(json.dumps(real, indent=2), encoding='utf-8')
nex = pyogrio.read_dataframe(hf, layer='nexus', read_geometry=False)
(work / 'partitions_1.json').write_text(json.dumps({'partitions': [{'id': 0, 'cat-ids': ids, 'nex-ids': sorted(nex['id']),
                                                     'remote-connections': []}]}), encoding='utf-8')
complete({'output_file': str(rp),
          'outputs': {'forcing': str(work / 'forcings' / 'forcings.nc'), 'routing': str(troute) if troute else None,
                      'config_dir': str(cfg), 'ngiab_dir': str(work), 'hydrofabric': str(gpkg)},
          'catchments': len(ids), 'time_steps': len(times), 'start': f'{start_s:%Y-%m-%d %H:%M}', 'end': f'{end_s:%Y-%m-%d %H:%M}',
          'formulation': 'SLOTH + PET + SNOW-17 + CFE' if use_snow else 'SLOTH + NOAH-OWP-Modular + CFE',
          'snow': {'mode': snow, 'snowfall_fraction': round(frac, 4), 'threshold_c': thr, 'fraction_min': fmin, 'snow17': use_snow},
          'forcing_cells': int(yy.size), 'forcing_cells_used': int((W > 0).any(axis=0).sum()),
          'attribute_columns': COL, 'template': 'NGIAB data preprocessor (CIROH-UA/NGIAB_data_preprocess) cfe, noah-owp-modular, t-route templates',
          'basin_precipitation_mm': round(float((P * div['areasqkm'].to_numpy()[:, None]).sum() / div['areasqkm'].sum()), 2)})
