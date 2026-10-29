from pathlib import Path
t = Path(inputs()['facts']).read_text(encoding='utf-8')
complete({'metrics': {'text': t[6800:8500]}})