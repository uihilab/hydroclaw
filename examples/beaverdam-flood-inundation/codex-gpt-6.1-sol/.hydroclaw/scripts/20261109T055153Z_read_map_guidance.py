from pathlib import Path
import json
print(json.dumps(Path('.agents/skills/hydro-maps-output/SKILL.md').read_text(encoding='utf-8'), ensure_ascii=True))