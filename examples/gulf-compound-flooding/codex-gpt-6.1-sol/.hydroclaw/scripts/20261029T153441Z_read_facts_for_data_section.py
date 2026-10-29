from pathlib import Path
complete({'summary': Path(inputs()['facts']).read_text(encoding='utf-8')})