# Citations (APA 7)

The paper uses APA Style, 7th edition, throughout: in-text citations, the reference list, and the data and software references. Formatting is automatic. Quarto renders the paper with the bundled `apa.csl`, and without Quarto the assembler writes APA 7 into the .docx and .tex itself. You write citation keys and never type a citation or a reference.

## Writing citations

| You write | Rendered (APA 7) |
|---|---|
| `[@HamedRao1998]` | (Hamed & Rao, 1998) |
| `[@Kendall1938; @HamedRao1998]` | (Hamed & Rao, 1998; Kendall, 1938), sorted as in the reference list |
| `@HamedRao1998 showed…` | Hamed and Rao (1998) showed… |
| `[-@HamedRao1998]` | (1998), when the authors are already named in the sentence |
| `[e.g., @Coles2001]` | (e.g., Coles, 2001) |
| `[@Coles2001, p. 45]` | (Coles, 2001, p. 45), only for a direct quotation or a specific passage |

APA 7 conventions that the renderer handles are "&" in parenthetical citations, "and" in narrative ones, "et al." from three authors, a/b suffixes for the same authors and year, and alphabetical order within a group. Avoid direct quotations; paraphrase and cite.

## What to cite

- **Methods and packages.** Every established method, through the keys in the facts' Methods part. Cite each package where Methods first uses it, through its `pkg_` key or its paper's key, with the version from the facts.
- **Datasets.** Cite every dataset where Study area and data describes it, through the key in the facts' Data citations. APA 7 treats a dataset as a reference in its own right, with its provider as author, "[Data set]", and the date the data were retrieved. The assembler adds the retrieval date.
- **Software.** Cite the runtimes and packages from the facts' Software part. The availability statements already cite them; Methods cites the ones it names.
- **Prior work.** Cite every factual claim about other studies, whether primary studies or the standard reference for a method.
- **Methods developed in the study.** These need no citation. Describe them in full and cite only the established components they build on.

## What counts as verified

A key from the facts (References available, Data citations, Software) is verified. Any other work may be cited only after all of the following hold:

1. Its DOI resolves, or for a report without a DOI, its publisher's landing page does.
2. The resolved record matches the authors, year, title and venue.
3. You have read at least the abstract, and it supports the specific sentence you attach the citation to.

If any check fails, or you cannot run them (no web access, a paywall, no identifier), do not cite the work. Write the sentence without the citation, or leave the claim out, and list it under "Needs a reference" in your report with what you believe the source is. Never cite from memory. Well-formed BibTeX does not show that a paper exists, and a plausible author-and-year pair is the most common fabrication.

## Adding a verified reference

Add the entry to `Reporting/paper/references.bib`, where it survives re-assembly. Take it from Crossref or the publisher instead of retyping it. Name the key after the first author and the year (`Milly2008`, then `Milly2008a`), using letters, digits and underscores only. Include `author` (with "and" between authors, and braces around an organization: `{U.S. Geological Survey}`), `title`, `journal` or `publisher`, `year`, `volume`, `number`, `pages`, and `doi`. Type a dataset `@dataset` and software `@software`, with `version`, `url` and `urldate`.

## After re-assembly

The assembler reports `unresolved_citations` and `datasets_without_citation`. Fix every unresolved key before you stop, by adding the verified entry or removing the citation. A dataset without a citation goes to the author, because its provider's preferred citation is needed and none should be invented. The reviewer checks every key again.
