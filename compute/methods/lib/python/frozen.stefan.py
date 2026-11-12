# Stefan solution for seasonal frost (freeze) and thaw penetration (Jumikis 1977 form, as Eq. 1 of
# Xie and Gough 2013; Nelson et al. 1997 for the active layer):
#   x = sqrt(2 k n I / Q_L),  I in K s (index in K d x 86400),  Q_L = L w rho_d  (or L rho_w theta)
# k thermal conductivity of the frozen soil (frost depth) or thawed soil (thaw depth / active layer),
# n the n-factor converting the air index to the surface index, L = 3.34e5 J kg-1 latent heat of
# fusion, w gravimetric water content with rho_d dry bulk density, or theta volumetric water content
# with rho_w = 1000 kg m-3. Sensible heat is neglected, so the depth is an upper estimate.
# Inputs: file = freezing index per season (freezing_index[_K_d] column, e.g. fi.xclim output);
# thawing (optional) = thawing index per year (thawing_index[_K_d]). Params: thermal_conductivity_frozen,
# thermal_conductivity_thawed (W m-1 K-1), water_content (volumetric) or gravimetric_water_content
# with dry_density_kg_m3, n_factor_freeze, n_factor_thaw (1), latent_heat_j_kg (3.34e5).
import numpy as np
import pandas as pd

p = inputs()
L = float(p.get('latent_heat_j_kg') or 3.34e5)
if p.get('water_content') is not None:
    QL, ql_note = L * 1000.0 * float(p['water_content']), 'L x 1000 kg m-3 x volumetric water content'
elif p.get('gravimetric_water_content') is not None and p.get('dry_density_kg_m3') is not None:
    QL, ql_note = L * float(p['gravimetric_water_content']) * float(p['dry_density_kg_m3']), 'L x gravimetric water content x dry density'
else:
    fail('give water_content (volumetric, m3 m-3) or gravimetric_water_content with dry_density_kg_m3')
if QL <= 0:
    fail('the volumetric latent heat must be positive (water content > 0)')


def index_column(key, var):
    path = p.get(key)
    if not path:
        return None, None
    d = pd.read_csv(path)
    col = p.get(f'{var}_column') or next((c for c in d.columns if str(c).lower() == var or str(c).lower().startswith(var + '_')), None)
    if col is None:
        fail(f"input '{key}' has no {var} column (columns: {', '.join(map(str, d.columns))})")
    period = d.columns[0] if d.columns[0] != col else None
    return d, (period, col)


def depth(index_kd, k, nf):
    return np.sqrt(2.0 * k * nf * np.clip(index_kd, 0, None) * 86400.0 / QL)


fd, (fp, fc) = index_column('file', 'freezing_index')
if fd is None:
    fail("input 'file' (freezing index) is missing")
if p.get('thermal_conductivity_frozen') is None:
    fail('thermal_conductivity_frozen (W m-1 K-1) is required for frost depth')
kf, nfz = float(p['thermal_conductivity_frozen']), float(p.get('n_factor_freeze') or 1)
res = pd.DataFrame({fp or 'period': fd[fp] if fp else range(len(fd)), 'freezing_index_K_d': fd[fc],
                    'frost_depth_m': np.round(depth(pd.to_numeric(fd[fc], errors='coerce').to_numpy(), kf, nfz), 3)})
outputs = {}
td, tinfo = index_column('thawing', 'thawing_index')
if td is not None:
    if p.get('thermal_conductivity_thawed') is None:
        fail('thermal_conductivity_thawed (W m-1 K-1) is required for thaw depth')
    kt, ntz = float(p['thermal_conductivity_thawed']), float(p.get('n_factor_thaw') or 1)
    tp, tc = tinfo
    tres = pd.DataFrame({tp or 'period': td[tp] if tp else range(len(td)), 'thawing_index_K_d': td[tc],
                         'active_layer_thickness_m': np.round(depth(pd.to_numeric(td[tc], errors='coerce').to_numpy(), kt, ntz), 3)})
    tpath = out('thaw_depth.csv')
    tres.to_csv(tpath, index=False)
    outputs['thawing'] = tpath
path = out('frost_depth.csv')
res.to_csv(path, index=False)
complete({'output_file': path, 'outputs': outputs, 'rows': len(res), 'latent_heat_volumetric_J_m3': QL, 'latent_heat_rule': ql_note,
          'thermal_conductivity_frozen': kf, 'n_factor_freeze': nfz, 'mean_frost_depth_m': float(np.nanmean(res.frost_depth_m)) if res.frost_depth_m.notna().any() else None,
          'method': 'Stefan equation x = sqrt(2 k n I / Q_L)'})
