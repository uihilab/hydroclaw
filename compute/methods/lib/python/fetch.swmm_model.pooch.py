# HydroClaw library script: fetch.swmm_model.pooch (capability fetch.urban.swmm_model).
# Downloads a published SWMM model (a .inp file or a zip archive holding one) with pooch and
# returns the .inp path. Files shipped with the model (rain-gage files, inflows) stay beside it.
import os
import zipfile
import pooch

p = inputs()
url = str(p.get('url') or '').strip()
if not url:
    fail('fetch.urban.swmm_model needs url (a .inp file or a zip archive of a SWMM model)')
member = str(p.get('member') or '').strip()
folder = os.path.abspath(out('swmm_model'))
os.makedirs(folder, exist_ok=True)
try:
    path = pooch.retrieve(url, known_hash=p.get('known_hash') or None, path=folder, fname='download' + (os.path.splitext(url.split('?')[0])[1] or ''), progressbar=False)
except Exception as e:
    fail(f'download of {url} failed: {type(e).__name__}: {e}')
files = [path]
if zipfile.is_zipfile(path):
    files = pooch.Unzip(extract_dir='model')  # short paths: Windows limits paths to 260 characters
    files = files(path, 'download', None)
inps = [f for f in files if f.lower().endswith('.inp')]
if not inps:
    fail(f'{url} holds no .inp file (files: {", ".join(os.path.basename(f) for f in files[:20])})')
if member:
    pick = [f for f in inps if os.path.basename(f) == member or f.replace('\\', '/').endswith('/' + member)]
    if not pick:
        fail(f'no .inp named {member} in {url}; it holds {", ".join(os.path.basename(f) for f in inps)}')
    inp = pick[0]
elif len(inps) == 1:
    inp = inps[0]
else:
    fail(f'{url} holds {len(inps)} .inp files; give member, one of: {", ".join(os.path.basename(f) for f in inps)}')
with open(inp, encoding='utf-8', errors='replace') as fh:
    text = fh.read()
if '[OPTIONS]' not in text.upper():
    fail(f'{os.path.basename(inp)} has no [OPTIONS] section; it is not a SWMM input file')
complete({'output_file': inp, 'rows': text.count('\n'), 'source': url, 'downloaded': path,
          'model_files': sorted(os.path.basename(f) for f in files if os.path.dirname(f) == os.path.dirname(inp)),
          'other_inp': sorted(os.path.basename(f) for f in inps if f != inp)})
