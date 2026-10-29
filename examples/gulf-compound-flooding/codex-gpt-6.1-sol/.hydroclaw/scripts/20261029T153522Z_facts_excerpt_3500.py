from pathlib import Path
t = Path(inputs()['facts']).read_text(encoding='utf-8')
complete({'metrics': {'text': t[3500:5100]}})