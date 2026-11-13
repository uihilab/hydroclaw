# Annual yield: each annual load divided by the drainage area (pandas DataFrame.div), in kg km-2 yr-1
# when the load column names its unit (tons = US short tons, tonnes or _t = metric, kg), else in the
# load's own unit per km2. Input: file (annual loads: date + load columns, or value_col / file_column);
# param drainage_area_km2.
import pandas as pd
p = inputs()
if not p.get('file'): fail("input 'file' (annual loads) is missing")
if p.get('drainage_area_km2') in (None, ''): fail('give drainage_area_km2')
area = float(p['drainage_area_km2'])
if not area > 0: fail(f'drainage_area_km2 must be positive, got {area}')
d = pd.read_csv(p['file'])
dc = next((c for c in d.columns if str(c).lower() in ('date', 'datetime', 'time', 'year', 'water_year')), None)
want = p.get('value_col') or p.get('file_column')
num = [c for c in d.columns if c != dc and pd.api.types.is_numeric_dtype(d[c])]
cols = [want] if want else ([c for c in num if 'load' in c.lower()] or [c for c in num if c.lower() not in ('year', 'water_year', 'n', 'count', 'coverage')])
if not cols or any(c not in d.columns for c in cols): fail(f'no load column found (columns: {", ".join(d.columns)}); give value_col')
def kg(c):
    c = c.lower()
    if 'tonnes' in c or c.endswith('_t') or '_t_' in c: return 1000.0, True
    if 'ton' in c: return 907.18474, True
    if 'kg' in c: return 1.0, True
    return 1.0, False
res = d[[dc]].copy() if dc else pd.DataFrame(index=d.index)
summary = {}
for c in cols:
    f, known = kg(c)
    name = f'yield_{c}' + ('_kg_km2_yr' if known else '_per_km2')
    res[name] = pd.to_numeric(d[c], errors='coerce').mul(f).div(area)
    summary[f'mean_{name}'] = float(res[name].mean())
path = out('annual_yield.csv'); res.to_csv(path, index=False)
complete({'output_file': path, 'years': int(res[name].notna().sum()), 'drainage_area_km2': area, 'columns': cols, **summary})
