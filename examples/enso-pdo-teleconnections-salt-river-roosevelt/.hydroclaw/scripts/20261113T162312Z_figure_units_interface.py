import inspect
import hydro_style
complete({'unit_members':[x for x in dir(hydro_style) if 'unit' in x.lower() or 'scope' in x.lower()], 'show_doc':hydro_style.show.__doc__, 'module_doc':hydro_style.__doc__})