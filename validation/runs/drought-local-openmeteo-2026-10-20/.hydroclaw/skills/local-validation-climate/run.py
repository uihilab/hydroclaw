import csv
import json
import os
import shutil
from pathlib import Path
project = Path.cwd()
source = project / 'Data/source/openmeteo_daily.csv'
with source.open(newline='', encoding='utf-8-sig') as f:
    rows = list(csv.DictReader(f))
if not rows or not {'date', 'precip_mm', 'pet_mm'}.issubset(rows[0]):
    print(json.dumps({'type': 'error', 'message': 'Climate fixture is empty or lacks date, precip_mm, pet_mm'}), flush=True)
    raise SystemExit(1)
out_dir = project / os.environ.get('SKILL_PARAM_OUTPUT_DIR', 'Data/raw')
out_dir.mkdir(parents=True, exist_ok=True)
out_file = out_dir / 'openmeteo_daily.csv'
shutil.copyfile(source, out_file)
print(json.dumps({'type':'complete','output_file':str(out_file),'outputs':[str(out_file)],'lat':os.environ['SKILL_PARAM_LAT'],'lon':os.environ['SKILL_PARAM_LON'],'start':rows[0]['date'],'end':rows[-1]['date'],'record_days':len(rows),'record_years':34.0}), flush=True)
