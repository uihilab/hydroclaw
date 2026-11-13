import inspect, json
import hydro_style
p=out('publication_helper_api.json')
with open(p,'w') as f: json.dump({k:{'signature':str(inspect.signature(getattr(hydro_style,k))),'doc':inspect.getdoc(getattr(hydro_style,k))} for k in ['apply_publication_style','finalize_figure','show','label']},f)
complete({'output_file':str(p)})