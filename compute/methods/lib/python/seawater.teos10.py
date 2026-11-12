# TEOS-10 seawater properties with gsw (IOC et al. 2010). One script for the family; the
# library entry's mode picks the property. Inputs are in-situ temperature, practical salinity and
# sea pressure (absolute salinity and conservative temperature are derived), or absolute salinity
# and conservative temperature when the table already has them. Latitude and longitude come from
# the step parameters or from lat/lon columns. Profile methods (N2, dynamic height) run per cast.
import numpy as np
import pandas as pd
import gsw

MODE = __MODE__
p = inputs()
d = pd.read_csv(p['file'])
cols = list(d.columns)


def find(*names):
    for n in names:
        for c in cols:
            if c == n or str(c).startswith(n + '_'):
                return pd.to_numeric(d[c], errors='coerce').to_numpy(float), c
    return None, None


def need(label, *names):
    v, _ = find(*names)
    if v is None:
        fail(f"input 'file' has no {label} column (looked for {', '.join(names)}; columns: {', '.join(map(str, cols))})")
    return v


def coord(param, *names):
    if p.get(param) is not None:
        return np.full(len(d), float(p[param]))
    v, _ = find(*names)
    return v


lat = coord('latitude', 'latitude', 'lat')
lon = coord('longitude', 'longitude', 'lon')
group, _ = find('cast', 'profile', 'profile_id', 'station')
derived = []


def pressure():
    return need('sea pressure (dbar)', 'sea_water_pressure', 'pressure', 'p')


def absolute_salinity(pr):
    sa, _ = find('sea_water_absolute_salinity', 'SA')
    if sa is not None:
        return sa
    sp = need('practical salinity', 'sea_water_practical_salinity', 'SP', 'salinity')
    if lat is None or lon is None:
        fail('absolute salinity from practical salinity needs latitude and longitude (parameters or lat/lon columns)')
    derived.append('absolute salinity from practical salinity with SA_from_SP (Absolute Salinity Anomaly Ratio atlas)')
    return gsw.SA_from_SP(sp, pr, lon, lat)


def conservative_temperature(sa, pr):
    ct, _ = find('sea_water_conservative_temperature', 'CT')
    if ct is not None:
        return ct
    t = need('in-situ temperature', 'sea_water_temperature', 'temperature', 't')
    derived.append('conservative temperature from in-situ temperature with CT_from_t')
    return gsw.CT_from_t(sa, t, pr)


def per_cast(fn):
    """Run fn(index) per cast (one profile when the table has no cast column), in pressure order."""
    keys = group if group is not None else np.zeros(len(d))
    parts = []
    for k in pd.unique(keys):
        idx = np.flatnonzero(keys == k)
        parts.append(fn(idx))
    return parts


res = d.copy()
note = {}
if MODE == 'p_from_z':
    z, zc = find('z', 'height')
    if z is None:
        z = -need('depth (positive down) or z (negative down)', 'depth')
    if lat is None:
        fail('pressure from depth needs latitude (parameter or lat column)')
    res['sea_water_pressure_dbar'] = gsw.p_from_z(z, lat)
    name = 'sea_water_pressure'
else:
    pr = pressure()
    sa = absolute_salinity(pr)
    if MODE == 'SA':
        res['sea_water_absolute_salinity_g_kg'] = sa
        name = 'sea_water_absolute_salinity'
    else:
        ct = conservative_temperature(sa, pr)
        if MODE == 'CT':
            res['sea_water_absolute_salinity_g_kg'] = sa
            res['sea_water_conservative_temperature_C'] = ct
            name = 'sea_water_conservative_temperature'
        elif MODE == 'rho':
            res['sea_water_density_kg_m3'] = gsw.rho(sa, ct, pr)
            res['sea_water_sigma_theta_kg_m3'] = gsw.sigma0(sa, ct)
            pref = p.get('reference_pressure_dbar')
            if pref not in (None, 0, '0'):
                res[f'potential_density_{float(pref):g}dbar_kg_m3'] = gsw.rho(sa, ct, float(pref))
            name = 'sea_water_density'
            note['density'] = 'in-situ density rho(SA, CT, p); sigma_theta = sigma0(SA, CT)'
        elif MODE == 'sound_speed':
            res['sound_speed_in_sea_water_m_s'] = gsw.sound_speed(sa, ct, pr)
            name = 'sound_speed_in_sea_water'
        elif MODE == 'spiciness0':
            res['sea_water_spiciness_kg_m3'] = gsw.spiciness0(sa, ct)
            name = 'sea_water_spiciness'
            note['spiciness'] = 'spiciness0 (McDougall and Krzysik 2015), referenced to 0 dbar'
        elif MODE == 'Nsquared':
            if lat is None:
                fail('buoyancy frequency needs latitude (parameter or lat column)')
            rows = []

            def n2(idx):
                o = np.argsort(pr[idx], kind='stable')
                i = idx[o]
                if len(i) < 2:
                    return
                N2, pmid = gsw.Nsquared(sa[i], ct[i], pr[i], lat[i])
                for j in range(len(N2)):
                    r = {'level': j + 1, 'sea_water_pressure_mid_dbar': pmid[j], 'buoyancy_frequency_squared_s-2': N2[j]}
                    if group is not None:
                        r = {'cast': group[i[0]], **r}
                    rows.append(r)
            per_cast(n2)
            res = pd.DataFrame(rows)
            name = 'buoyancy_frequency_squared'
            note['levels'] = 'N2 at the mid-pressure between adjacent levels, raw differences (no smoothing)'
        elif MODE == 'dyn_height':
            pref = float(p.get('reference_pressure_dbar', 2000))
            out_dh = np.full(len(d), np.nan)

            def dh(idx):
                o = np.argsort(pr[idx], kind='stable')
                i = idx[o]
                if pr[i].min() <= pref <= pr[i].max():
                    out_dh[i] = gsw.geo_strf_dyn_height(sa[i], ct[i], pr[i], p_ref=pref)
            per_cast(dh)
            res['dynamic_height_anomaly_m2_s2'] = out_dh
            res['steric_sea_level_m'] = out_dh / 9.7963
            name = 'steric_sea_level'
            note['reference_pressure_dbar'] = pref
            note['steric_height'] = 'dynamic height anomaly divided by 9.7963 m s-2 (Gill 1982); NaN for casts that do not reach the reference pressure'
        else:
            fail(f'unknown TEOS-10 mode {MODE!r}')

path = out(f'{name}.csv')
res.to_csv(path, index=False)
complete({'output_file': str(path), 'rows': int(len(res)), 'mode': MODE, 'gsw_version': gsw.__version__,
          'derived': derived, **note})
