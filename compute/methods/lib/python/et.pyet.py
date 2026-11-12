# Reference and potential evapotranspiration with pyet (Vremec et al. 2024). One script for the
# family; the library entry's mode picks the method. Daily values with a date column. Latitude is
# taken in degrees (pyet works in radians). Wind measured above 2 m is reduced to 2 m with FAO-56
# eq. 47. Columns may carry unit suffixes (_c, _k, _pct, _m_s, _km_h, _mj_m2_day, _w_m2, _h).
import numpy as np
import pandas as pd
import pyet

MODE = __MODE__
p = inputs()
d = pd.read_csv(p['file'])
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'timestamp')), None)
if dc is None:
    fail("input 'file' has no date column; evapotranspiration needs dated daily values")
d[dc] = pd.to_datetime(d[dc], errors='coerce')
d = d.dropna(subset=[dc]).set_index(dc).sort_index()
if len(d) > 2:
    step = d.index.to_series().diff().dt.total_seconds().median() / 86400
    if not 0.9 <= step <= 1.1:
        fail(f"input 'file' is not daily (median step {step:.2f} days); this method needs daily values")
UNITS = {'c', 'degc', 'k', 'f', 'pct', 'percent', 'm_s', 'km_h', 'mj_m2_day', 'mj_m2_d', 'w_m2', 'h', 'hours', 'kpa', 'mm'}


def find(*names):
    for n in names:
        for c in d.columns:
            rest = str(c)[len(n) + 1:] if str(c).startswith(n + '_') else None
            if c == n or (rest is not None and rest.lower() in UNITS):
                unit = '' if c == n else rest.lower()
                return pd.to_numeric(d[c], errors='coerce'), unit
    return None, None


def temperature(*names):
    v, u = find(*names)
    if v is None:
        return None
    return v - 273.15 if u == 'k' else (v - 32) * 5 / 9 if u == 'f' else v


tmax = temperature('air_temperature_max', 'tmax')
tmin = temperature('air_temperature_min', 'tmin')
tmean = temperature('air_temperature', 'air_temperature_mean', 'tmean')
if tmean is None and tmax is not None and tmin is not None:
    tmean = (tmax + tmin) / 2
if tmean is None:
    fail("input 'file' needs mean air temperature, or daily maximum and minimum (air_temperature_max, air_temperature_min)")
if p.get('latitude') is None:
    fail('evapotranspiration needs the latitude in degrees (parameter latitude)')
lat = float(p['latitude']) * np.pi / 180
used = {}

if MODE == 'hamon':
    # method 2: day length squared times saturated vapour density at Tmean, Hamon's coefficient
    # (Hamon 1963; Ansorge et al. 2019 eq. 12). pyet's default (method 0) is Oudin's simplified
    # form with an uncalibrated k = 1, about 60% higher.
    et = pyet.hamon(tmean, lat=lat, method=2)
    used['method'] = 'Hamon (1963) with saturated vapour density (pyet method 2, Ansorge et al. 2019 eq. 12)'
elif MODE == 'oudin':
    et = pyet.oudin(tmean, lat=lat)
    used['method'] = 'Oudin et al. (2005), k1 = 100, k2 = 5'
elif MODE == 'pm_fao56':
    wind, wu = find('wind_speed', 'wind')
    if wind is None:
        fail("FAO-56 Penman-Monteith needs wind speed (column wind_speed, m/s or km/h)")
    if wu == 'km_h':
        wind = wind / 3.6
    zw = float(p.get('wind_height', 2))
    if zw != 2:
        wind = wind * 4.87 / np.log(67.8 * zw - 5.42)
        used['wind'] = f'reduced from {zw:g} m to 2 m with FAO-56 eq. 47'
    rs, ru = find('shortwave_radiation', 'solar_radiation', 'rs')
    if rs is not None and ru == 'w_m2':
        rs = rs * 0.0864
    n, _ = find('sunshine_duration', 'sunshine')
    if rs is None and n is None:
        fail('FAO-56 Penman-Monteith needs solar radiation (shortwave_radiation, MJ m-2 d-1 or W m-2) or sunshine hours (sunshine_duration)')
    rhmax, _ = find('relative_humidity_max', 'rhmax')
    rhmin, _ = find('relative_humidity_min', 'rhmin')
    rh, _ = find('relative_humidity', 'rh')
    ea = None
    hum = p.get('humidity', 'relative_humidity')
    td = temperature('dewpoint_temperature', 'dewpoint')
    vp, vu = find('vapor_pressure', 'vapour_pressure', 'ea')
    if hum == 'dewpoint_temperature' or (rh is None and rhmax is None and td is not None):
        ea = 0.6108 * np.exp(17.27 * td / (td + 237.3))
        used['humidity'] = 'vapour pressure from dewpoint (FAO-56 eq. 14)'
    elif hum == 'vapor_pressure' or (rh is None and rhmax is None and vp is not None):
        ea = vp
        used['humidity'] = 'measured vapour pressure (kPa)'
    elif hum == 'tmin' or (rh is None and rhmax is None):
        if tmin is None:
            fail('no humidity column and no Tmin to estimate vapour pressure from')
        ea = 0.6108 * np.exp(17.27 * tmin / (tmin + 237.3))
        used['humidity'] = 'vapour pressure estimated from Tmin (FAO-56 eq. 48)'
    else:
        used['humidity'] = 'RHmax and RHmin (FAO-56 eq. 17)' if rhmax is not None and rhmin is not None else 'mean relative humidity (FAO-56 eq. 19)'
    elev = p.get('elevation')
    et = pyet.pm_fao56(tmean, wind, rs=rs, tmax=tmax, tmin=tmin, rhmax=rhmax, rhmin=rhmin,
                       rh=None if rhmax is not None and rhmin is not None else rh, ea=ea,
                       elevation=float(elev) if elev is not None else None, lat=lat, n=n)
    used['method'] = 'FAO-56 Penman-Monteith, short grass, G = 0 for daily steps; Angstrom a = 0.25, b = 0.50 when sunshine hours give Rs'
else:
    fail(f'unknown pyet mode {MODE!r}')

res = pd.DataFrame({'date': et.index.strftime('%Y-%m-%d'), 'reference_evapotranspiration_mm': np.asarray(et, float)})
path = out('reference_evapotranspiration.csv')
res.to_csv(path, index=False)
v = res['reference_evapotranspiration_mm']
complete({'output_file': str(path), 'days': int(v.notna().sum()), 'mean_mm_day': float(v.mean()) if v.notna().any() else None,
          'latitude_deg': float(p['latitude']), 'pyet_version': pyet.__version__, **used})
