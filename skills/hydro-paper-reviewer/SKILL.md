---
name: hydro-paper-reviewer
description: Reviews a hydrology manuscript for structural completeness, citation integrity, and whether its claimed results are actually backed by validated compute output.
version: 1.0

inputs:
  - id: manuscript
    label: Manuscript Files
    type: directory
    required: true
    formats: [Markdown, LaTeX]
    description: Draft manuscript produced by hydro-paper-writing, in Reporting/paper/.
  - id: claim_results
    label: Persisted Claim Results
    type: directory
    required: false
    formats: [JSON]
    description: Quality-check results from compute skill runs, in Simulation/analysis/claims/.

outputs:
  - id: review_result
    label: Structured Review Result
    path: Reporting/paper/review_result.json
    format: JSON
    description: Machine-readable checklist — section completeness, citation issues, and whether claims are backed by validated compute output.

creates_directories: []

requires:
  skills: []
  packages: []
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
Reviews a draft hydrology manuscript against three criteria — structural completeness, citation integrity, and whether the results it claims are actually backed by validated compute output — and writes a single structured JSON checklist. This is deliberately a *reviewer*, not a *writer*: it never edits the manuscript itself, only reports on it. Run `hydro-paper-writing` first if no draft exists yet.

### What you need before running this skill
1. A draft manuscript in `Reporting/paper/` (`main.md` or `main.tex`) from `hydro-paper-writing`.
2. Whatever compute results the manuscript relies on, in `Simulation/analysis/` — and, if any of them come from a skill that computes a `claim_result` (flood frequency, baseflow separation, SPI, water balance, Mann-Kendall, percentile rank, QAQC, resample, Open-Meteo fetch), the persisted result in `Simulation/analysis/claims/<skillId>_<timestamp>.json`.

### What this skill produces
- `Reporting/paper/review_result.json` — the structured checklist described below.

### Passing output to the next skill
`review_result.json` is read directly by the Evaluation tab's Manuscript Review panel. Nothing downstream needs to read the manuscript itself again — just this file.

---

# Hydrology Manuscript Review

## Step 1 — Locate the Manuscript

Read `Reporting/paper/main.md` (preferred) or `Reporting/paper/main.tex`. If neither exists, write a `review_result.json` with `overallReady: false` and a note telling the user to run `hydro-paper-writing` first — do not fabricate a review of a manuscript that doesn't exist.

## Step 2 — Section Completeness Check

Check for each of the standard sections `hydro-paper-writing` produces (see its `SKILL.md` Step 3 for the full structure): Title, Abstract, Introduction, Study Area, Data and Methods, Results, Discussion, Conclusions, References. For each, record whether it's present and non-trivial (a heading alone with no real content underneath counts as absent).

## Step 3 — Citation Integrity Check

Apply the verification principles from `inno-reference-audit` (read its `SKILL.md`):
- Every in-text citation should resolve to an entry in `references.bib` / the reference list, and vice versa.
- For citations to the standard hydrology references `hydro-paper-writing` already lists verbatim (Hersbach et al. 2020, Funk et al. 2015, McKee et al. 1993, Daly et al. 2008, Nash & Sutcliffe 1970, Gupta et al. 2009), confirm they match that exact text — flag if reworded or details changed.
- For any other citation, use WebSearch to confirm the paper exists and the author/year/title match. Flag (don't silently pass) anything you cannot verify — never assume a citation is real just because it looks well-formatted.

## Step 4 — Claims-Backed Check

This is the check that catches a manuscript describing a result the underlying compute never actually validated:
1. Scan `Simulation/analysis/claims/*.json` for persisted claim results (each has `{skillId, ranAt, claimResult}`).
2. For each quantitative claim in the manuscript's Results section (e.g. "the LP3 distribution fit the data well", "baseflow index was within expected range"), check whether a corresponding `claimResult` entry exists and whether its checks passed (e.g. `distribution_fit_pass: true`, `bfi_in_range: true`).
3. If a claim in the text has no matching persisted claim result, or the matching result actually failed, flag it explicitly — do not let a failed or unverified claim pass silently just because the prose reads confidently.

## Step 5 — Write `review_result.json`

```json
{
  "reviewedAt": "<ISO timestamp>",
  "manuscriptPath": "Reporting/paper/main.md",
  "sections": [
    { "name": "Abstract", "present": true },
    { "name": "Study Area", "present": false }
  ],
  "citationIssues": [
    { "citation": "Smith et al. 2019", "issue": "Could not verify via WebSearch — may not exist" }
  ],
  "claimsBacked": {
    "checked": 3,
    "backed": 2,
    "unbacked": [
      { "claim": "distribution fit the observed data well", "reason": "No claim_result found for this skill run" }
    ]
  },
  "overallReady": false,
  "notes": "One-paragraph summary of what needs to be fixed before submission."
}
```

`overallReady` is `true` only if every standard section is present, there are zero unresolved citation issues, and every quantitative claim is backed by a passing persisted claim result. Be conservative — a manuscript with even one unbacked claim or unverifiable citation is not submission-ready.

## Token Efficiency Rules

1. Read the manuscript and claim files before asking any questions.
2. Do not re-run any compute skill yourself to "check" a result — only read what's already persisted in `Simulation/analysis/claims/`. If nothing is persisted for a claim, that's a finding (unbacked), not something to go compute yourself.
3. Report findings in one pass; don't ask the user section-by-section.
