---
name: hydro-paper-writing
description: Writes hydrology-specific scientific papers targeting academic journals.
version: 1.0

inputs:
  - id: analysis_results
    label: Analysis Results
    type: directory
    required: true
    formats: [NetCDF, CSV, PNG, PDF]
    description: Analysis results, figures, and datasets in the project directory.

outputs:
  - id: manuscript
    label: Manuscript Files
    path: Reporting/paper/
    format: PDF
    description: Publication-ready manuscript files including LaTeX, Markdown, and references.

creates_directories:
  - Reporting/paper/
  - Reporting/paper/figures/

requires:
  skills: []
  packages: []
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
This skill produces publication-ready hydrology manuscripts by automatically reading analysis results, figures, and data from the project directory and formatting them for specific academic journals.

### What you need before running this skill
1. Source datasets used in the analysis.
2. Analysis scripts and methodology context.
3. Analysis results including NetCDF, CSV files, and figures.
4. Project context descriptions in README.md or CLAUDE.md.

### What this skill produces
- Reporting/paper/main.tex (LaTeX format)
- Reporting/paper/main.md (Markdown format)
- Reporting/paper/references.bib (BibTeX format)
- Reporting/paper/figures/ (PNG/PDF format)

### Directory structure created
```
Reporting/
  paper/
    figures/
```

### Passing output to the next skill
The final outputs are saved in the Reporting/paper/ directory, ready for final review or submission by the user.

# Hydrology Scientific Paper Writing

## Overview

This skill produces publication-ready hydrology manuscripts. It reads all analysis results,
figures, and data from the project directory automatically — do NOT ask the user to describe
what they computed. Read the files first.

---

## Step 1 — Gather Project Content

Before writing a single word, read ALL of the following:

```
Project/
  Data/                    <- source datasets used (record names and sources)
  Simulation/core_code/    <- analysis/model code (understand methodology from code)
  Simulation/analysis/     <- output NetCDF, CSV, figures (.png, .pdf)
  Analysis/                <- hydrographs, metrics, and other intermediate outputs
  Reporting/paper/         <- any existing draft sections
  README.md                <- project description
  CLAUDE.md                <- project context
```

Extract:
- Study area (basin name, lat/lon bounds, country/region)
- Datasets used (ERA5, CHIRPS, USGS NWIS, PRISM, etc.)
- Time period analyzed
- Methods applied (SPI, bias correction, MODFLOW, ML model, etc.)
- Key results (figures, tables, metrics)
- Any existing paper text

---

## Step 2 — Determine Target Journal

Ask the user which journal to target if not specified. Use this guide:

| Journal | Scope | Typical length | Impact |
|---|---|---|---|
| WRR (Water Resources Research) | Broad hydrology, modeling, data | 8,000-10,000 words | High |
| JHM (J. Hydrometeorology) | Precipitation, land-atmosphere | 6,000-9,000 words | High |
| HESS (Hydrol. Earth Syst. Sci.) | Open access, Earth system | 6,000-10,000 words | High |
| JH (Journal of Hydrology) | Applied hydrology | 5,000-8,000 words | High |
| GRL (Geophysical Research Letters) | Short, high-impact findings | 3,500-4,000 words | Very High |
| Nature Water | Transformative water science | 3,000-5,000 words + extended | Highest |

---

## Step 3 — Standard Hydrology Paper Structure

### Title
- Lead with the key variable, method, or finding
- Include geographic scope and time period if space allows
- Examples:
  - "Bias Correction of ERA5 Precipitation over the Colorado River Basin Using Quantile Mapping (1981-2020)"
  - "Spatiotemporal Trends in Standardized Precipitation Index across the Contiguous United States"
  - "Physics-Informed Neural Networks for Streamflow Forecasting: Application to Arid Catchments"

### Abstract (250-300 words for WRR/JHM/HESS; 150 words for GRL/Nature Water)
Structure:
1. Context: Why this matters (1-2 sentences)
2. Gap: What is unknown or unresolved (1-2 sentences)
3. Objective: What this study does (1 sentence)
4. Study area and data: Where, what datasets, what period (1-2 sentences)
5. Methods: Key methodological contribution (1-2 sentences)
6. Key results: Numbers matter here — include specific metrics (2-3 sentences)
7. Significance: Broader implications (1-2 sentences)

### 1. Introduction (600-1000 words)
Sections:
1. **Problem context**: Global/regional significance of the hydro variable
2. **Literature review**: 10-20 relevant citations, organized by sub-topic
3. **Research gap**: What previous studies did not address
4. **Study objectives**: 3-5 numbered objectives
5. **Paper structure**: "The remainder of this paper is organized as follows..."

### 2. Study Area (400-600 words)
- Geographic description with coordinates
- Climate classification (Koppen-Geiger)
- Hydrology: basin area, mean annual precipitation, runoff, major rivers
- Land use and topography
- **Figure 1**: Map of study area (mention if this figure exists in Simulation/analysis/)

### 3. Data and Methods (1000-1800 words)

#### 3.1 Data
For EACH dataset used, format as:

**ERA5:**
> ERA5 fifth-generation ECMWF atmospheric reanalysis data (Hersbach et al., 2020) were obtained
> from the Copernicus Climate Data Store (CDS) at 0.25° × 0.25° spatial resolution and hourly
> temporal resolution, covering [TIME PERIOD]. The [VARIABLE NAME] variable (parameter code: [CODE])
> was aggregated to [daily/monthly] totals using [method].

**CHIRPS v2.0:**
> The Climate Hazards Group InfraRed Precipitation with Station data version 2.0 (CHIRPS; Funk et al., 2015)
> provides quasi-global daily precipitation estimates at 0.05° spatial resolution. Monthly accumulations
> were obtained from [URL/CDS] for the period [TIME PERIOD].

**USGS NWIS:**
> Daily mean streamflow data were obtained from the U.S. Geological Survey (USGS) National Water
> Information System (NWIS; https://waterservices.usgs.gov) for gauging station [SITE NUMBER]
> ([SITE NAME]; drainage area: [X] km²). Records covering [TIME PERIOD] with less than 5% missing
> data were retained.

**PRISM:**
> The Parameter-elevation Regressions on Independent Slopes Model (PRISM; Daly et al., 2008) provides
> high-resolution (4 km) gridded climate data for the contiguous United States. Monthly precipitation
> and temperature normals (1991-2020) were used for bias correction reference.

#### 3.2 Methods
Document each method with equations using LaTeX math notation:

**SPI:**
> The Standardized Precipitation Index (SPI; McKee et al., 1993) was computed by fitting a two-parameter
> Gamma distribution $\Gamma(\alpha, \beta)$ to monthly precipitation totals for each calendar month
> separately. The probability density function is:
> $$f(x; \alpha, \beta) = \frac{x^{\alpha-1} e^{-x/\beta}}{\beta^\alpha \Gamma(\alpha)}, \quad x > 0$$
> The cumulative distribution function was transformed to the standard normal using:
> $$\text{SPI} = \Phi^{-1}[F(x)]$$
> where $\Phi^{-1}$ is the inverse standard normal CDF and $F(x)$ is the Gamma CDF evaluated at
> precipitation value $x$.

**Bias Correction (Quantile Mapping):**
> Quantile mapping was applied to correct systematic biases in [SOURCE] relative to [REFERENCE]:
> $$P_{\text{corrected}} = F_{\text{obs}}^{-1}[F_{\text{raw}}(P_{\text{raw}})]$$
> where $F_{\text{obs}}$ and $F_{\text{raw}}$ are the empirical CDFs of observed and raw precipitation.

**Model Evaluation Metrics:**
> Model performance was assessed using: Root Mean Square Error (RMSE), Nash-Sutcliffe Efficiency (NSE),
> Kling-Gupta Efficiency (KGE), and Percent Bias (PBIAS):
> $$\text{NSE} = 1 - \frac{\sum_{t=1}^{T}(Q_\text{obs}^t - Q_\text{sim}^t)^2}{\sum_{t=1}^{T}(Q_\text{obs}^t - \bar{Q}_\text{obs})^2}$$

### 4. Results (1000-2000 words)

Structure results around the figures and tables in Simulation/analysis/:
- Each major figure gets 2-4 paragraphs
- Lead with what the figure shows, then quantify the key finding
- Always state numbers with units and uncertainty where available
- Use past tense: "Figure 2 shows...", "Results indicated...", "The analysis revealed..."

### 5. Discussion (800-1200 words)
1. **Restate key findings** briefly (not a copy of Results)
2. **Compare with literature**: How do your results compare to previous studies?
3. **Physical interpretation**: Why do these patterns exist?
4. **Limitations and uncertainty**: Data limitations, model assumptions, spatial scale issues
5. **Implications**: For water resources management, climate adaptation, future research

### 6. Conclusions (400-600 words)
- Numbered list of 4-6 conclusions
- Each conclusion directly answers one of the objectives from the Introduction
- Final paragraph on future research directions

### References
Format depends on journal:
- **WRR/GRL** (AGU journals): Author, A. A., Author, B. B., & Author, C. C. (Year). Title. *Journal Name*, *Volume*(Issue), Pages. https://doi.org/...
- **HESS** (EGU journal): Author, A. A., Author, B. B., and Author, C. C.: Title, J. Name, Vol, Pages, https://doi.org/..., Year.
- **JH** (Elsevier): Author, A.A., Author, B.B., Year. Title. Journal Name Volume, Pages. https://doi.org/...

### Standard Hydrology References (always cite when using these datasets/methods)

```
Hersbach, H., et al. (2020). The ERA5 global reanalysis. Q. J. R. Meteorol. Soc., 146, 1999-2049. https://doi.org/10.1002/qj.3803

Funk, C., et al. (2015). The climate hazards infrared precipitation with stations. Sci. Data, 2, 150066. https://doi.org/10.1038/sdata.2015.66

McKee, T. B., Doesken, N. J., & Kleist, J. (1993). The relationship of drought frequency and duration to time scales. Proc. 8th Conf. Applied Climatology, 179-183.

Daly, C., et al. (2008). Physiographically sensitive mapping of climatological temperature and precipitation across the conterminous United States. Int. J. Climatol., 28, 2031-2064.

Nash, J. E., & Sutcliffe, J. V. (1970). River flow forecasting through conceptual models part I. J. Hydrol., 10(3), 282-290.

Gupta, H. V., et al. (2009). Decomposition of the mean squared error and NSE. J. Hydrol., 377, 80-91.
```

---

## Output Files

Save the manuscript to `Reporting/paper/`:
- `Reporting/paper/main.tex` — full LaTeX document
- `Reporting/paper/main.md` — Markdown version (for review)
- `Reporting/paper/references.bib` — BibTeX references
- `Reporting/paper/figures/` — copy of figures from Simulation/analysis/ with publication-quality naming (Fig01_study_area.png, etc.)
- `Reporting/paper/supplementary.tex` — supplementary material if needed

---

## Token Efficiency Rules

1. Read all project files BEFORE asking any questions
2. Draft the full paper in one pass, then ask for review — do not ask section by section
3. If a figure description is needed but the figure file cannot be read, describe what it should show based on the results data
4. Use the standard citation text above verbatim — do not rephrase established dataset citations
5. Do not ask the user to provide information that can be extracted from scripts or result files
