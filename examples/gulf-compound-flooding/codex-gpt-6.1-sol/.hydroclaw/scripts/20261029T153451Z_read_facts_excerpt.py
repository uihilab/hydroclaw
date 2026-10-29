from pathlib import Path
t = Path(inputs()['facts']).read_text(encoding='utf-8')
complete({'metrics': {'facts_length': len(t), 'facts_text': t}, 'results': [{'label':'Facts', 'value':t}], 'facts_excerpt': t[:12000]})