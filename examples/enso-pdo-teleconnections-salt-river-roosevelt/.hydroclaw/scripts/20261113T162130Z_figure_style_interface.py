import inspect
from hydro_style import finalize_figure, apply_publication_style, show, label
complete({'finalize_signature':str(inspect.signature(finalize_figure)), 'style_signature':str(inspect.signature(apply_publication_style)), 'show_signature':str(inspect.signature(show)), 'label_signature':str(inspect.signature(label))})