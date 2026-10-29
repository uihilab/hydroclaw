import csv
import json
import os
import shutil
from pathlib import Path

project = Path.cwd()
source = Path(os.environ.get('SKILL_PARAM_SOURCE_FILE', project / 'Data/source/usgs_01646500_peaks.csv')).resolve()
site = os.environ['SKILL_PARAM_SITE']
with source.open(newline='', encoding='utf-8-sig') as f:
    rows = list(csv.DictReader(f))
if not rows or not {'date', 'water_year', 'flow_cfs'}.issubset(rows[0]):
    print(json.dumps({'type': 'error', 'message': 'Fixture is empty or lacks expected peak-flow columns'}), flush=True)
    raise SystemExit(1)
out_dir = project / os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Data/raw')
out_dir.mkdir(parents=True, exist_ok=True)
out_file = out_dir / f'usgs_{site}_peaks.csv'
shutil.copyfile(source, out_file)
years = sorted({int(r['water_year']) for r in rows})
result = {
    'type': 'complete',
    'output_file': str(out_file),
    'outputs': [str(out_file)],
    'site': site,
    'n_peaks': len(rows),
    'record_years': len(years),
    'water_years': [years[0], years[-1]],
    'source': str(source),
    'claim_result': {'at_least_10_peaks': len(rows) >= 10},
}
print(json.dumps(result), flush=True)
