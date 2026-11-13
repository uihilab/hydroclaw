import inspect, json
import hydro_style
info = {k: str(inspect.signature(getattr(hydro_style,k))) for k in ['apply_publication_style','finalize_figure','show','label']}
print(json.dumps(info))
complete({'helper_signatures':info})