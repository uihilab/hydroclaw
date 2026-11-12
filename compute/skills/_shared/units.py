"""
compute/skills/_shared/units.py
Display units for a study's figures and tables: SI or US customary, the
study's choice (Scope → units; by default US customary for places in the
United States, SI elsewhere). The plan passes it to each step as
display_units. Scripts compute in SI and convert only what they show:

    from units import show, label, to_si
    q_cms = to_si(df['flow_cfs'], 'discharge', 'us')      # inputs to SI
    ax.plot(t, show(q_cms, 'discharge'))                  # SI to the study's units
    ax.set_ylabel(label('Discharge', 'discharge'))        # "Discharge (ft³/s)"

Each quantity has one SI unit (QUANTITIES): depth is rainfall or runoff depth in mm,
water_depth is flow or flood depth in m, area is km². Values in another SI unit name it:
show(cells * dx * dy, 'area', si='m²'), show(depth_m, 'depth', si='m').
"""
import os

# quantity: (SI unit, US unit, US per SI); temperature is affine.
QUANTITIES = {
    'length': ('m', 'ft', 3.280839895),
    'elevation': ('m', 'ft', 3.280839895),
    'water_level': ('m', 'ft', 3.280839895),
    'discharge': ('m³/s', 'ft³/s', 35.31466672),
    'depth': ('mm', 'in', 1 / 25.4),
    'water_depth': ('m', 'ft', 3.280839895),
    'rate': ('mm/day', 'in/day', 1 / 25.4),
    'area': ('km²', 'mi²', 0.386102159),
    'velocity': ('m/s', 'ft/s', 3.280839895),
    'wind': ('m/s', 'mph', 2.236936292),
    'volume': ('m³', 'acre-ft', 1 / 1233.48184),
    'distance': ('km', 'mi', 0.621371192),
    'temperature': ('°C', '°F', None),
}


def system():
    """'si' or 'us'."""
    v = (os.environ.get('SKILL_PARAM_DISPLAY_UNITS') or os.environ.get('HYDROCLAW_UNITS') or 'si').strip().lower()
    return 'us' if v == 'us' else 'si'


def unit(quantity):
    si, us, _ = QUANTITIES[quantity]
    return us if system() == 'us' else si


# SI units a value may come in, in metres to the power of its dimension.
SCALE = {'mm': 1e-3, 'cm': 1e-2, 'm': 1.0, 'km': 1e3,
         'm²': 1.0, 'm2': 1.0, 'ha': 1e4, 'km²': 1e6, 'km2': 1e6,
         'm³': 1.0, 'm3': 1.0, 'm³/s': 1.0, 'm3/s': 1.0, 'l/s': 1e-3,
         'mm/day': 1e-3, 'm/day': 1.0, 'm/s': 1.0, '°C': None}


def _rescale(values, quantity, si):
    """Values in SI unit `si` in the quantity's own SI unit."""
    base = QUANTITIES[quantity][0]
    if si is None or si == base:
        return values
    if quantity == 'temperature' and si in ('K', 'kelvin'):
        return values - 273.15   # absolute temperatures only; a difference in K equals one in °C
    if SCALE.get(si) is None or SCALE.get(base) is None:
        raise ValueError(f"cannot convert {si} to {base} for {quantity}; give values in {base}")
    return values * (SCALE[si] / SCALE[base])


def show(values, quantity, si=None):
    """SI values in the study's units (numbers, numpy arrays and pandas objects).
    si: the SI unit the values are in when it is not the quantity's own (e.g. 'm²' for area)."""
    values = _rescale(values, quantity, si)
    if system() == 'si':
        return values
    _, _, k = QUANTITIES[quantity]
    return values * 9 / 5 + 32 if k is None else values * k


def to_si(values, quantity, frm):
    """Values given in `frm` ('si' or 'us') in SI."""
    if frm == 'si':
        return values
    _, _, k = QUANTITIES[quantity]
    return (values - 32) * 5 / 9 if k is None else values / k


def label(name, quantity):
    return f"{name} ({unit(quantity)})"
