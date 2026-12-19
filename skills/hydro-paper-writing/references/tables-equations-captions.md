# Tables, equations and captions

The manuscript is Quarto Markdown. The assembler renders it to Word in the house style (Times New Roman 12 pt,
booktabs tables with the caption above, figure captions below, equations numbered in a right-hand column), and
Quarto renders the same syntax when it is installed. All text in tables and figures is 12 pt, the size of the body.
The numbers and places in the examples below illustrate the form only; they are not facts of any study.

## Tables

```markdown
| Station | Annual maxima (n) | 10-year level (m) | 100-year level (m) |
|:--------|------------------:|------------------:|-------------------:|
| Galveston Pier 21 | 13 | 0.92 | 1.28 |
| Pensacola | 33 | 0.81 | 1.65 |

: Annual-maximum skew surge and GEV return levels at the three tide stations, 1990–2023, with 95%
profile-likelihood intervals in Supplementary Table S4. {#tbl-return-levels}
```

- The caption line follows the table and starts with `: `; its id `{#tbl-…}` lets the text cite it as
  `@tbl-return-levels`. The renderer writes "Table N." in bold before it and places it above the table.
- The caption is a noun phrase that says what is tabulated and under what conditions (place, period, method, data).
- Units in column headers in parentheses; the same precision within a column; numbers right-aligned (`---:`),
  text left-aligned (`:---`). Abbreviations and footnote letters (`^a^`) are defined in a sentence after the table.
- A table earns its place when more than about five numbers would sit in one paragraph. The text states the
  pattern and cites the table; it never reads the table aloud.
- At 12 pt a full-width table holds about six columns: split or transpose a wider one rather than shrinking text.
  A table of more than about 15 rows belongs in the supplement, where the assembler already keeps the full records.
- Typical tables in a HydroClaw paper: the study matrix (place, identifier, size, data, period, questions); data
  products; model or method performance per place and period; the key results per place.

## Equations

```markdown
the return level for a return period of $T$ years is

$$z_T = \mu - \frac{\sigma}{\xi}\left[1 - \left(-\ln(1 - 1/T)\right)^{-\xi}\right],$$ {#eq-return-level}

where $\mu$, $\sigma$ and $\xi$ are the location, scale and shape parameters of the GEV distribution.
```

- The introducing sentence ends so the equation completes it ("is", "are", "was computed as"), with no colon before
  it; the equation ends with a comma or period, and a "where" clause right after defines every symbol with its unit.
- Cite it as `@eq-return-level` (rendered "Eq. 1"); numbering follows the order of appearance.
- Keep two to six equations in the main text (the quantities the results report); derivations go to the supplement.
- Copy standard forms from the cited source; never improvise an equation for an established method.
- Inline math for single symbols and short relations: `$\tau = 0.085$`, `$\chi(u)$`. Units are plain text with
  pandoc superscripts (`m^3^ s^−1^`), not math.

## Figure captions

```markdown
![Annual-maximum skew surge and fitted GEV return levels at Galveston Pier 21, Pensacola and Apalachicola,
1990–2023. (a–c) One station per panel. Points are annual maxima, solid lines the fitted return levels, and
shaded bands the 95% profile-likelihood intervals. Data: NOAA CO-OPS.](path/from/facts.png){#fig-q4-levels}
```

- The facts give each figure's path and id; write the caption. The renderer writes "Figure N." in bold before it.
- First sentence: what the whole figure shows, with its place, period and data. Then each panel in reading order,
  "(a) … (b, c) …"; the encodings once (lines, symbols, colours, bands); units; and the data source at the end.
- The caption lets a reader understand the figure without the text, and it never interprets ("showing that…").
- 40–120 words is normal, up to about 150 for a dense multi-panel figure.
- Cite every figure in the text, in order of first mention, where its point is made ("…rose to 1.65 m
  (@fig-q4-levels)."), never with "Figure 3 shows…" at the start of a paragraph.
