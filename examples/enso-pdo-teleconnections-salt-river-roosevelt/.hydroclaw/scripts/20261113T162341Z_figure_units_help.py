import inspect
import hydro_style
path=out('units_interface.txt')
with open(path,'w') as f: f.write(inspect.getsource(hydro_style.unit.__globals__['system']))
complete({'output_file':path})