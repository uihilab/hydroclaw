from pathlib import Path
p = inputs()['facts']
print(Path(p).read_text(encoding='utf-8'))
complete({'read': 'facts.md'})