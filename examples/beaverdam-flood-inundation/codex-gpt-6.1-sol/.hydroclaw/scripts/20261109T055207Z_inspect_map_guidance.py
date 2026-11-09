from pathlib import Path
import json
raise ValueError(json.dumps({'guidance':Path('.agents/skills/hydro-maps-output/SKILL.md').read_text(encoding='utf-8'),'outputs':[str(p) for p in Path('Analysis/q1/inundation_simulation').glob('*')]}, ensure_ascii=True))