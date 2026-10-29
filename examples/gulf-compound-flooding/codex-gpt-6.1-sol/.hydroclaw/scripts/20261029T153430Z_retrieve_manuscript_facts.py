from pathlib import Path
complete({'facts': Path(inputs()['facts']).read_text(encoding='utf-8')})