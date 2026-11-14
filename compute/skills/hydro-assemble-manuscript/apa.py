"""
APA Style (7th edition) citations and references for the manuscript.

Used by run.py for the facts sheet and for the .docx and .tex written when
Quarto is not installed (with Quarto, the bundled apa.csl formats the paper).

  Bibliography(entries)        entries: {key: parsed BibTeX entry}
    .intext(keys)              "(Coles, 2001; Hamed & Rao, 1998)"
    .narrative(key)            "Hamed and Rao (1998)"
    .reference(key)            [(text, italic), ...] for the reference list
    .reference_text(key)       the same as plain text (italics as *...*)
    .ordered()                 keys in reference-list order

Entries are parsed BibTeX ({'kind', 'author', 'title', ...}); an APA string
from the method graph ({'cite': ...}) is parsed into the same fields.
"""
import re
from datetime import date

MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
          'September', 'October', 'November', 'December']

LATEX = [(r'\&', '&'), (r'\%', '%'), (r'\_', '_'), (r'\$', '$'), ('---', '—'), ('--', '–'),
         (r'\textendash', '–'), (r'\textemdash', '—'), ('~', ' ')]
ACCENTS = {'"': {'a': 'ä', 'o': 'ö', 'u': 'ü', 'A': 'Ä', 'O': 'Ö', 'U': 'Ü', 'e': 'ë', 'i': 'ï'},
           "'": {'a': 'á', 'e': 'é', 'i': 'í', 'o': 'ó', 'u': 'ú', 'E': 'É', 'n': 'ń', 'c': 'ć', 'y': 'ý'},
           '`': {'a': 'à', 'e': 'è', 'i': 'ì', 'o': 'ò', 'u': 'ù'},
           '^': {'a': 'â', 'e': 'ê', 'i': 'î', 'o': 'ô', 'u': 'û'},
           '~': {'n': 'ñ', 'a': 'ã', 'o': 'õ', 'N': 'Ñ'},
           'c': {'c': 'ç', 'C': 'Ç'}, 'v': {'s': 'š', 'c': 'č', 'z': 'ž', 'r': 'ř', 'e': 'ě', 'S': 'Š', 'C': 'Č', 'Z': 'Ž'}}


def clean(s):
    """BibTeX/LaTeX text to plain text."""
    s = str(s or '')
    s = re.sub(r'</?(?:b|i|em|strong|sup|sub|scp|span)[^>]*>', '', s)
    s = re.sub(r'\\url\{([^}]*)\}', r'\1', s)
    s = re.sub(r'\\i(?![a-zA-Z])', 'i', s)
    s = re.sub(r'\\(?:textit|emph|textbf|mathrm|text)\{([^}]*)\}', r'\1', s)

    def accent(m):
        table = ACCENTS.get(m.group(1), {})
        return table.get(m.group(2), m.group(2))
    s = re.sub(r'\{?\\(["\'`^~cv])\s*\{?([A-Za-z])\}?\}?', accent, s)
    s = re.sub(r'\{\\(ss|o|O|ae|AE|l|L)\}', lambda m: {'ss': 'ß', 'o': 'ø', 'O': 'Ø', 'ae': 'æ', 'AE': 'Æ', 'l': 'ł', 'L': 'Ł'}[m.group(1)], s)
    for a, b in LATEX:
        s = s.replace(a, b)
    s = s.replace('{', '').replace('}', '')
    return re.sub(r'\s+', ' ', s).strip()


def split_top(s, sep):
    """Split on a separator word outside braces (BibTeX 'and')."""
    out, depth, cur, i = [], 0, '', 0
    pat = re.compile(rf'\s+{sep}\s+', re.I)
    while i < len(s):
        c = s[i]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
        if depth == 0:
            m = pat.match(s, i)
            if m:
                out.append(cur)
                cur = ''
                i = m.end()
                continue
        cur += c
        i += 1
    out.append(cur)
    return [x.strip() for x in out if x.strip()]


def initials(first):
    """'Thomas Alan' -> 'T. A.'; 'Jean-Pierre' -> 'J.-P.'; already 'T. A.' stays."""
    parts = []
    for word in re.split(r'\s+', clean(first)):
        if not word:
            continue
        hy = [w for w in word.split('-') if w]
        parts.append('-'.join(f"{w[0].upper()}." for w in hy if w[0].isalpha()) or word)
    return ' '.join(p for p in parts if p)


PARTICLES = {'van', 'von', 'de', 'der', 'den', 'da', 'di', 'del', 'della', 'du', 'la', 'le', 'ter', 'dos', 'das', 'al'}


def parse_person(raw):
    raw = raw.strip()
    if raw.lower() == 'others':
        return {'others': True}
    if raw.startswith('{') and raw.endswith('}') and raw.count('{') == 1:
        return {'org': clean(raw)}
    parts = [p.strip() for p in split_commas(raw)]
    if len(parts) >= 2:          # Last, First  or  Last, Jr, First
        last, first = parts[0], parts[-1]
        suffix = parts[1] if len(parts) == 3 else ''
        if len(parts) == 3 and re.fullmatch(r'(Jr|Sr|I{2,3}|IV)\.?', parts[2].strip()):
            first, suffix = parts[1], parts[2]   # Last, First, Jr
        last = clean(last)
        if last.isupper() and len(last) > 1:
            last = last.title()
        return {'last': last, 'first': first, 'suffix': clean(suffix)}
    words = clean(raw).split()
    if len(words) == 1:
        return {'last': words[0], 'first': ''}
    # First von Last: the surname starts at the first lower-case particle, else the last word.
    idx = next((i for i, w in enumerate(words[:-1]) if w.lower() in PARTICLES and i > 0), len(words) - 1)
    return {'last': ' '.join(words[idx:]), 'first': ' '.join(words[:idx])}


def split_commas(s):
    out, depth, cur = [], 0, ''
    for c in s:
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
        if c == ',' and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += c
    out.append(cur)
    return out


def people(field):
    if not field:
        return []
    field = field.strip()
    if field.startswith('{') and field.endswith('}') and not re.search(r'\}\s+and\s+\{', field) and field.count('{') == 1:
        return [{'org': clean(field)}]
    return [parse_person(p) for p in split_top(field, 'and')]


def ref_name(p):
    """'Cohn, T. A.' for the reference list."""
    if p.get('org'):
        return p['org']
    ini = initials(p.get('first', ''))
    name = f"{p['last']}, {ini}" if ini else p['last']
    return f"{name}, {p['suffix']}" if p.get('suffix') else name


def author_list(ps):
    """APA 7: up to 20 names, '&' before the last; 21 or more: 19, ellipsis, the last."""
    has_others = any(p.get('others') for p in ps)
    ps = [p for p in ps if not p.get('others')]
    names = [ref_name(p) for p in ps]
    if not names:
        return ''
    if len(names) > 20:
        return ', '.join(names[:19]) + ', . . . ' + names[-1]
    if has_others:
        return ', '.join(names) + ', et al.'
    if len(names) == 1:
        return names[0]
    return ', '.join(names[:-1]) + ', & ' + names[-1]


def surname(p):
    return p.get('org') or p.get('last') or '?'


def end(s):
    s = s.rstrip()
    return s if s.endswith(('.', '?', '!')) else s + '.'


# ── APA strings from the method graph ─────────────────────────────────────────
def from_apa_string(key, ref):
    """Fields from a graph reference: {'cite': 'Cohn, T. A., ... (1997). Title. Journal, 33(9), 2089–2096.', 'doi', 'url'}."""
    cite = ref.get('cite', '')
    m = re.match(r'^(.*?)\s*\((\d{4}[a-z]?|n\.d\.)\)\.\s*(.*)$', cite)
    e = {'kind': 'misc', 'key': key, 'doi': ref.get('doi', ''), 'url': ref.get('url', ''), '_apa': cite}
    if not m:
        e.update(title=cite, author_people=[{'org': key}], year='n.d.')
        return e
    who, year, rest = m.group(1).strip().rstrip('.'), m.group(2), m.group(3).strip()
    found = re.findall(r'([^,&]+?),\s*((?:[A-Z][a-z]?\.(?:\s|-)?)+)', who)
    e['author_people'] = [{'last': l.strip(), 'first': f.strip()} for l, f in found] or [{'org': who}]
    e['year'] = year
    rest = re.sub(r'\s*https?://\S+$', '', rest).strip()
    art = re.match(r'^(.+?\.)\s+([^.]+?),\s*(\d+)(?:\((\w+)\))?,\s*([\w–-]+)\.?$', rest)
    if art:
        e.update(kind='article', title=art.group(1).rstrip('.'), journal=art.group(2), volume=art.group(3),
                 number=art.group(4) or '', pages=art.group(5))
    else:
        title, _, publisher = rest.partition('. ')
        e.update(title=title.rstrip('.'), publisher=publisher.rstrip('.'))
    return e


# ── The bibliography ──────────────────────────────────────────────────────────
class Bibliography:
    def __init__(self, entries, dataset_keys=(), software_keys=()):
        self.e = {}
        for k, v in entries.items():
            v = dict(v)
            if 'author_people' not in v:
                v['author_people'] = people(v.get('author') or v.get('editor') or '')
            if not v['author_people']:
                v['author_people'] = [{'org': clean(v.get('institution') or v.get('publisher') or v.get('title') or k)}]
            if k in dataset_keys and v.get('kind', 'misc') == 'misc':
                v['kind'] = 'dataset'
            if k in software_keys and v.get('kind', 'misc') == 'misc':
                v['kind'] = 'software'
            self.e[k] = v
        self._suffix = self._disambiguate()

    def year(self, k):
        y = clean(self.e[k].get('year', '')) or 'n.d.'
        return y + self._suffix.get(k, '')

    def _disambiguate(self):
        """Same authors and year: 2001a, 2001b (by title)."""
        groups = {}
        for k, v in self.e.items():
            sig = (tuple(surname(p) for p in v['author_people'] if not p.get('others')), clean(v.get('year', '')) or 'n.d.')
            groups.setdefault(sig, []).append(k)
        out = {}
        for ks in groups.values():
            if len(ks) > 1:
                for i, k in enumerate(sorted(ks, key=lambda x: clean(self.e[x].get('title', '')).lower())):
                    out[k] = '-' + chr(97 + i) if (clean(self.e[k].get('year', '')) or 'n.d.') == 'n.d.' else chr(97 + i)
        return out

    def _who(self, k, narrative):
        ps = [p for p in self.e[k]['author_people'] if not p.get('others')]
        many = any(p.get('others') for p in self.e[k]['author_people'])
        if not ps:
            return k
        if len(ps) == 1 and not many:
            return surname(ps[0])
        if len(ps) == 2 and not many:
            return f"{surname(ps[0])} {'and' if narrative else '&'} {surname(ps[1])}"
        return f"{surname(ps[0])} et al."

    def has(self, k):
        return k in self.e

    def narrative(self, k):
        return f"{self._who(k, True)} ({self.year(k)})" if k in self.e else f"[{k}?]"

    def parenthetical_item(self, k):
        return f"{self._who(k, False)}, {self.year(k)}" if k in self.e else f"{k}?"

    def intext(self, keys):
        """One parenthetical citation for several works, ordered as the reference list (APA 7, 8.12)."""
        keys = [k for k in dict.fromkeys(keys)]
        known = sorted([k for k in keys if k in self.e], key=self.sort_key)
        return '(' + '; '.join([self.parenthetical_item(k) for k in known] + [f"{k}?" for k in keys if k not in self.e]) + ')'

    def sort_key(self, k):
        v = self.e[k]
        names = tuple((surname(p).lower(), initials(p.get('first', '')).lower()) for p in v['author_people'] if not p.get('others'))
        y = clean(v.get('year', ''))
        return (names[:1], len(names) > 1, names[1:], (0 if y in ('', 'n.d.') else 1), y, self._suffix.get(k, ''))

    def ordered(self, keys=None):
        return sorted([k for k in (keys if keys is not None else self.e) if k in self.e], key=self.sort_key)

    def _locator(self, v):
        doi = clean(v.get('doi', ''))
        if doi:
            return 'https://doi.org/' + re.sub(r'^https?://(dx\.)?doi\.org/', '', doi)
        url = clean(v.get('url', '')) or clean(re.search(r'\\url\{([^}]*)\}', v.get('howpublished', '') or '').group(1)
                                               if re.search(r'\\url\{', v.get('howpublished', '') or '') else '')
        return url

    def reference(self, k):
        """[(text, italic)] for one reference-list entry, APA 7."""
        v = self.e[k]
        kind = v.get('kind', 'misc').lower()
        segs = []
        add = lambda t, it=False: segs.append((t, it))
        authors = author_list(v['author_people'])
        is_editor = not v.get('author') and v.get('editor') and 'author_people' in v
        add(end(authors + (' (Ed.).' if is_editor and len(v['author_people']) == 1 else ' (Eds.).' if is_editor else '')) + ' ')
        add(f"({self.year(k)}). ")
        title = clean(v.get('title', ''))
        if title.isupper():
            title = title.capitalize()
        loc = self._locator(v)
        version = clean(v.get('version', ''))
        publisher = clean(v.get('publisher') or v.get('institution') or v.get('organization') or v.get('school') or '')
        hp = clean(v.get('howpublished', ''))
        if hp.startswith('http'):
            hp = ''
        if kind == 'article':
            add(end(title) + ' ')
            journal = clean(v.get('journal', ''))
            if journal:
                add(journal, True)
                vol, num, pages = clean(v.get('volume', '')), clean(v.get('number', '')), clean(v.get('pages', '')).replace('--', '–').replace('-', '–')
                if vol:
                    add(', ')
                    add(vol, True)
                if num:
                    add(f"({num.replace('-', '–')})")
                if pages:
                    add(f", {pages}")
                add('. ')
        elif kind in ('book', 'manual'):
            ed = clean(v.get('edition', ''))
            add(title, True)
            add((f" ({ed} ed.)" if ed and not ed.lower().startswith('1') else '') + '. ')
            if publisher and publisher not in authors:
                add(end(publisher) + ' ')
        elif kind in ('incollection', 'inbook'):
            add(end(title) + ' ')
            eds = people(v.get('editor', ''))
            ed_names = ', '.join(f"{initials(p.get('first', ''))} {p.get('last', '')}".strip() if not p.get('org') else p['org'] for p in eds)
            add('In ' + (f"{ed_names} ({'Ed.' if len(eds) == 1 else 'Eds.'}), " if eds else ''))
            add(clean(v.get('booktitle', '')), True)
            pages = clean(v.get('pages', '')).replace('--', '–')
            add((f" (pp. {pages})" if pages else '') + '. ')
            if publisher:
                add(end(publisher) + ' ')
        elif kind in ('inproceedings', 'conference'):
            add(end(title) + ' ')
            add('In ')
            add(clean(v.get('booktitle', '')), True)
            pages = clean(v.get('pages', '')).replace('--', '–')
            add((f" (pp. {pages})" if pages else '') + '. ')
            if publisher:
                add(end(publisher) + ' ')
        elif kind in ('techreport', 'report'):
            add(title, True)
            num = clean(v.get('number', ''))
            rtype = clean(v.get('type', '')) or 'Report'
            add((f" ({rtype} No. {num})" if num else '') + '. ')
            if publisher and publisher not in authors:
                add(end(publisher) + ' ')
        elif kind in ('phdthesis', 'mastersthesis', 'thesis'):
            add(title, True)
            what = 'Doctoral dissertation' if kind == 'phdthesis' else "Master's thesis"
            add(f" [{what}{', ' + publisher if publisher else ''}]. ")
        elif kind == 'dataset':
            add(title, True)
            add((f" (Version {version})" if version else '') + ' [Data set]. ')
            if publisher and publisher not in authors:
                add(end(publisher) + ' ')
        elif kind == 'software':
            add(title, True)
            add((f" (Version {version})" if version else '') + ' [Computer software]. ')
            if publisher and publisher not in authors:
                add(end(publisher) + ' ')
        else:
            add(title, True)
            add('. ')
            if hp and hp not in authors:
                add(end(hp) + ' ')
            elif publisher and publisher not in authors:
                add(end(publisher) + ' ')
        urldate = clean(v.get('urldate', ''))
        if loc:
            if urldate and kind in ('dataset', 'software', 'misc') and not clean(v.get('doi', '')):
                add(f"Retrieved {long_date(urldate)}, from {loc}")
            else:
                add(loc)
        return [(t, it) for t, it in segs if t]

    def reference_text(self, k, markdown=True):
        return ''.join((f"*{t.strip()}*" + (' ' if t.endswith(' ') else '')) if it and markdown else t for t, it in self.reference(k)).strip()


def long_date(iso):
    try:
        y, m, d = (int(x) for x in str(iso)[:10].split('-'))
        return f"{MONTHS[m - 1]} {d}, {y}"
    except Exception:
        return str(iso)


def bibtex(key, v):
    """A BibLaTeX entry for Quarto/citeproc (with apa.csl): dataset and software types, url and urldate fields."""
    kind = v.get('kind', 'misc')
    ps = v.get('author_people') or people(v.get('author', ''))
    au = ' and '.join(('{' + p['org'] + '}') if p.get('org') else f"{p.get('last', '')}, {p.get('first', '')}".strip(', ') for p in ps if not p.get('others'))
    fields = [('author', au)]
    for f in ('title', 'journal', 'booktitle', 'year', 'volume', 'number', 'pages', 'publisher', 'institution', 'version', 'doi', 'url', 'urldate', 'note'):
        val = v.get(f)
        if val:
            fields.append((f, clean(val) if f not in ('title',) else str(val)))
    if not v.get('url') and re.search(r'\\url\{', v.get('howpublished', '') or ''):
        fields.append(('url', re.search(r'\\url\{([^}]*)\}', v['howpublished']).group(1)))
    body = ',\n'.join(f"  {f} = {{{val}}}" for f, val in fields if val)
    return f"@{kind}{{{key},\n{body}\n}}"


def today_iso():
    return date.today().isoformat()
