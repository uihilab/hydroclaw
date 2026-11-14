# Journal requirements

The assembler's `journal` parameter sets the template (`generic`, `agu`, `copernicus`). The requirements below are the ones most often missed; they change, so check the journal's current author guidelines before submission and tell the author which items you could not confirm.

## AGU (Water Resources Research, Geophysical Research Letters, JGR, Earth's Future)

- **Key Points**: three, each at most 140 characters, stating findings, not methods.
- **Abstract**: at most 250 words.
- **Plain Language Summary**: required by most AGU journals; for a general audience, no jargon or abbreviations.
- **Open Research** section (replaces a data availability statement): every dataset and software package with a citation and a persistent identifier (DOI) where one exists. The assembler's Data availability and Software and code availability sections are the starting point; the author must add repository DOIs for archived data or code.
- GRL has a length limit (publication units); flag a draft that is clearly over it.

## Copernicus (Hydrology and Earth System Sciences, Natural Hazards and Earth System Sciences)

- End sections: **Code availability**, **Data availability** (or a combined "Code and data availability"), **Author contributions**, **Competing interests**. Author contributions and competing interests are the author's to write; leave them as marked placeholders.
- Data and code are expected in public repositories with DOIs.
- The Copernicus LaTeX template (`quarto add quarto-journals/copernicus`) handles layout.

## Elsevier (Journal of Hydrology, Environmental Modelling & Software, Advances in Water Resources)

- **Highlights**: three to five bullet points, each at most 85 characters including spaces.
- **Data availability** statement, and **CRediT authorship contribution statement** and **Declaration of competing interest** (the author's).
- Graphical abstract optional.

## ASCE (Journal of Hydrologic Engineering, Journal of Water Resources Planning and Management)

- **Data Availability Statement** in ASCE's required wording categories.
- Check whether the journal requires a **Practical Applications** section; if so, it is the author's to write.

## Length

The default target of about 10,000 words of main text suits full research articles in WRR, HESS, Journal of Hydrology and similar journals. Letters and short-format journals (GRL, ERL) are far shorter. Set `target_words` at assembly to the journal's limit, and flag a draft that exceeds it.

## References

The paper is formatted in APA 7 by default. Many journals accept any consistent author–year style at first submission; check the author guide. When a journal requires its own style, its Quarto template or CSL file replaces `apa.csl` at the final formatting step, and the citation keys stay the same.

## For every journal

- Keywords (four to six, not repeating the title).
- Figures at the journal's resolution (the figure skills write 300-dpi PNG and vector PDF).
- Acknowledgements and funding: the author's.
- If the paper reproduces published values (the Reproduction appendix), say so in Methods and keep the appendix or move it to the supplement as the journal prefers.
