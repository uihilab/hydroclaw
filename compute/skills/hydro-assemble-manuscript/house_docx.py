"""Word output in the Hydroinformatics Lab house style (PaperTemplates paper-docx-build, FluxCell/GRADIS).

The document starts from reference.docx (Times New Roman 12 pt body, 1.15 spacing, justified text, the styles
Title Block, Author Block, Label, Heading 1-3, Body Text, First Paragraph, Image Caption, Table Caption and
Bibliography). Tables get booktabs rules (top, below the header, bottom; no vertical lines), 12 pt text and the
caption above; figures get the caption below with a bold "Figure N." label; display equations sit in a borderless
two-column row with "(N)" on the right. Inline LaTeX and pandoc super/subscripts become Unicode and real
super/subscript runs, so the text never shows dollar signs or carets. No pandoc needed.
"""
import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

HERE = Path(__file__).resolve().parent
REFERENCE = HERE / 'reference.docx'

GREEK = {
    'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ε', 'varepsilon': 'ε', 'zeta': 'ζ', 'eta': 'η',
    'theta': 'θ', 'kappa': 'κ', 'lambda': 'λ', 'mu': 'μ', 'nu': 'ν', 'xi': 'ξ', 'pi': 'π', 'rho': 'ρ', 'sigma': 'σ',
    'tau': 'τ', 'phi': 'φ', 'varphi': 'φ', 'chi': 'χ', 'psi': 'ψ', 'omega': 'ω', 'Gamma': 'Γ', 'Delta': 'Δ',
    'Theta': 'Θ', 'Lambda': 'Λ', 'Sigma': 'Σ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω',
}
SYMBOLS = {
    'times': '×', 'cdot': '·', 'pm': '±', 'leq': '≤', 'le': '≤', 'geq': '≥', 'ge': '≥', 'neq': '≠', 'approx': '≈',
    'sim': '~', 'infty': '∞', 'partial': '∂', 'nabla': '∇', 'sum': 'Σ', 'prod': 'Π', 'int': '∫', 'mid': '|',
    'rightarrow': '→', 'to': '→', 'leftarrow': '←', 'degree': '°', 'circ': '°', 'propto': '∝', 'ln': 'ln', 'log': 'log',
    'exp': 'exp', 'max': 'max', 'min': 'min', 'quad': ' ', 'qquad': '  ', ',': ' ', ';': ' ', '!': '', ' ': ' ',
}


def latex_runs(tex):
    """Inline LaTeX to (text, vertical) runs; vertical is None, 'super' or 'sub'. Covers what papers use inline:
    Greek letters, operators, \\text{}, \\mathrm{}, \\bar{}, \\hat{}, \\frac{}{}, ^{} and _{}."""
    s = tex.strip()
    s = re.sub(r'\\(?:text|mathrm|mathit|mathbf|operatorname|textrm)\{([^{}]*)\}', r'\1', s)
    s = re.sub(r'\\bar\{([^{}]*)\}|\\overline\{([^{}]*)\}', lambda m: (m.group(1) or m.group(2)) + '\u0304', s)
    s = re.sub(r'\\hat\{([^{}]*)\}', lambda m: m.group(1) + '\u0302', s)
    s = re.sub(r'\\frac\{([^{}]*)\}\{([^{}]*)\}', r'\1/\2', s)
    s = re.sub(r'\\left|\\right', '', s)
    s = re.sub(r'\\([A-Za-z]+|[,;! ])', lambda m: GREEK.get(m.group(1), SYMBOLS.get(m.group(1), m.group(1))), s)
    s = re.sub(r'(^|[\s=(])-(?=\d)', '\\1\u2212', s)  # minus sign before a number
    out = []
    for m in re.finditer(r'\^\{([^{}]*)\}|\^(\S)|_\{([^{}]*)\}|_(\S)|([^^_]+)', s):
        if m.group(1) is not None or m.group(2) is not None:
            out.append(((m.group(1) if m.group(1) is not None else m.group(2)), 'super'))
        elif m.group(3) is not None or m.group(4) is not None:
            out.append(((m.group(3) if m.group(3) is not None else m.group(4)), 'sub'))
        elif m.group(5):
            out.append((m.group(5).replace('{', '').replace('}', ''), None))
    return out


def inline_runs(text):
    """Markdown inline text to runs (text, bold, italic, code, vertical): **bold**, *italic*, `code`, $math$,
    pandoc ^super^ and ~sub~."""
    out = []
    # Underscore italics only at word boundaries, so identifiers (pkg_python, skew_surge) stay as they are.
    pattern = r'(\$[^$]+\$|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|(?<![\w\\])_[^_\s][^_]*_(?!\w)|`[^`]+`|\^[^^\s]+\^|~[^~\s]+~)'
    for part in re.split(pattern, text):
        if not part:
            continue
        if part.startswith('$') and part.endswith('$') and len(part) > 2:
            for t, v in latex_runs(part[1:-1]):
                out.append((t, False, v is None and bool(re.fullmatch(r'[A-Za-zα-ωΑ-Ω]', t.strip())), False, v))
        elif part.startswith('**'):
            out.append((part[2:-2], True, False, False, None))
        elif part.startswith('`'):
            out.append((part[1:-1], False, False, True, None))
        elif part.startswith('^') and part.endswith('^') and len(part) > 2:
            out.append((part[1:-1], False, False, False, 'super'))
        elif part.startswith('~') and part.endswith('~') and len(part) > 2:
            out.append((part[1:-1], False, False, False, 'sub'))
        elif (part.startswith('*') or part.startswith('_')) and len(part) > 2:
            out.append((part[1:-1], False, True, False, None))
        else:
            out.append((part, False, False, False, None))
    return out


def _borders(tbl, spec):
    tblPr = tbl._tbl.tblPr
    for old in tblPr.findall(qn('w:tblBorders')):
        tblPr.remove(old)
    b = OxmlElement('w:tblBorders')
    for side, val in spec:
        e = OxmlElement(f'w:{side}')
        e.set(qn('w:val'), val)
        if val == 'single':
            e.set(qn('w:sz'), '8')
            e.set(qn('w:color'), '000000')
        b.append(e)
    tblPr.append(b)


def _cell_bottom_rule(cell, sz=6):
    tcPr = cell._tc.get_or_add_tcPr()
    borders = tcPr.find(qn('w:tcBorders'))
    if borders is None:
        borders = OxmlElement('w:tcBorders')
        tcPr.append(borders)
    e = OxmlElement('w:bottom')
    e.set(qn('w:val'), 'single')
    e.set(qn('w:sz'), str(sz))
    e.set(qn('w:color'), '000000')
    borders.append(e)


class HouseDoc:
    """A Word document in the house style, written block by block."""

    def __init__(self):
        self.doc = Document(str(REFERENCE)) if REFERENCE.exists() else Document()
        body = self.doc.element.body
        for el in list(body):
            if el.tag != qn('w:sectPr'):
                body.remove(el)
        names = {s.name for s in self.doc.styles}
        self.style = lambda name, fallback='Normal': name if name in names else fallback
        self.after_heading = True

    def runs(self, p, text, transform=None, size=None):
        # Citations and cross-references are resolved on the whole text first, then the text is split into runs.
        for t, bold, italic, code, vertical in inline_runs(transform(text) if transform else text):
            r = p.add_run(t)
            r.bold, r.italic = bold or None, italic or None
            if code:
                r.font.name = 'Consolas'
            if vertical == 'super':
                r.font.superscript = True
            elif vertical == 'sub':
                r.font.subscript = True
            if size:
                r.font.size = Pt(size)
        return p

    def title(self, text):
        self.runs(self.doc.add_paragraph(style=self.style('Title Block', 'Title')), text)

    def authors(self, names):
        if names:
            self.runs(self.doc.add_paragraph(style=self.style('Author Block')), ', '.join(names))

    def label(self, text):
        self.doc.add_paragraph(text, style=self.style('Label', 'Heading 2'))
        self.after_heading = True

    def heading(self, text, level):
        self.doc.add_heading(text, min(max(level, 1), 3))
        self.after_heading = True

    def paragraph(self, text, transform=None):
        style = self.style('First Paragraph' if self.after_heading else 'Body Text')
        self.after_heading = False
        return self.runs(self.doc.add_paragraph(style=style), text, transform)

    def bullets(self, items, transform=None):
        for item in items:
            self.runs(self.doc.add_paragraph(style=self.style('List Bullet', 'Body Text')), item, transform)
        self.after_heading = False

    def figure(self, path, caption, number, transform=None):
        if path and Path(path).exists():
            p = self.doc.add_paragraph(style=self.style('Captioned Figure', 'Normal'))
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.keep_with_next = True
            p.add_run().add_picture(str(path), width=Inches(6.5))
        cap = self.doc.add_paragraph(style=self.style('Image Caption', 'Caption'))
        if number:
            cap.add_run(f'Figure {number}. ').bold = True
        self.runs(cap, caption, transform)
        self.after_heading = False

    def table(self, rows, caption=None, number=None, aligns=None, transform=None, label='Table'):
        if caption or number:
            cap = self.doc.add_paragraph(style=self.style('Table Caption', 'Caption'))
            cap.paragraph_format.keep_with_next = True
            if number:
                cap.add_run(f'{label} {number}. ').bold = True
            if caption:
                self.runs(cap, caption, transform)
        ncol = max(len(r) for r in rows)
        tbl = self.doc.add_table(rows=len(rows), cols=ncol)
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        tblPr = tbl._tbl.tblPr
        tw = OxmlElement('w:tblW')
        tw.set(qn('w:w'), '5000')
        tw.set(qn('w:type'), 'pct')
        tblPr.append(tw)
        _borders(tbl, (('top', 'single'), ('bottom', 'single'), ('left', 'nil'), ('right', 'nil'), ('insideH', 'nil'), ('insideV', 'nil')))
        for i, row in enumerate(rows):
            for j in range(ncol):
                cell = tbl.cell(i, j)
                para = cell.paragraphs[0]
                para.paragraph_format.space_before = Pt(1)
                para.paragraph_format.space_after = Pt(1)
                para.paragraph_format.line_spacing = 1.0
                a = (aligns or [None] * ncol)[j] if aligns and j < len(aligns) else None
                para.alignment = {'right': WD_ALIGN_PARAGRAPH.RIGHT, 'center': WD_ALIGN_PARAGRAPH.CENTER}.get(a, WD_ALIGN_PARAGRAPH.LEFT)
                text = row[j] if j < len(row) else ''
                self.runs(para, text, transform, size=12)
                if i == 0:
                    for r in para.runs:
                        r.bold = True
                    _cell_bottom_rule(cell)
        self.doc.add_paragraph(style=self.style('Body Text')).paragraph_format.space_after = Pt(0)
        self.after_heading = False

    def equation(self, tex, number):
        tbl = self.doc.add_table(rows=1, cols=2)
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        _borders(tbl, tuple((s, 'nil') for s in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV')))
        for i, w in enumerate((Inches(5.9), Inches(0.6))):
            tbl.columns[i].width = w
            tbl.rows[0].cells[i].width = w
        left = tbl.rows[0].cells[0].paragraphs[0]
        left.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for t, v in latex_runs(tex):
            r = left.add_run(t)
            r.font.superscript = v == 'super' or None
            r.font.subscript = v == 'sub' or None
        right = tbl.rows[0].cells[1].paragraphs[0]
        right.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if number:
            right.add_run(f'({number})')
        self.after_heading = False

    def reference(self, parts):
        p = self.doc.add_paragraph(style=self.style('Bibliography', 'Normal'))
        p.paragraph_format.left_indent = Inches(0.5)
        p.paragraph_format.first_line_indent = Inches(-0.5)
        for t, italic in parts:
            p.add_run(t).italic = italic or None

    def save(self, path):
        self.doc.save(str(path))
        return Path(path)
