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
"""
import os

# quantity: (SI unit, US unit, US per SI); temperature is affine.
QUANTITIES = {
    'length': ('m', 'ft', 3.280839895),
    'elevation': ('m', 'ft', 3.280839895),
    'water_level': ('m', 'ft', 3.280839895),
    'discharge': ('m³/s', 'ft³/s', 35.31466672),
    'depth': ('mm', 'in', 1 / 25.4),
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


def show(values, quantity):
    """SI values in the study's units (numbers, numpy arrays and pandas objects)."""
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
