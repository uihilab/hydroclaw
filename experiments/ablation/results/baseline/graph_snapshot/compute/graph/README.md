# The HydroClaw method graph

Everything HydroClaw can plan with lives here as data: what kinds of data exist, what can be computed from what, by which methods, in which packages, checked against which reference values, from which datasets. Planning, tool search, gap detection, skill induction and the coverage benchmark all read this one graph (`server/utils/graph.js`). Adding a domain means adding a file; no code changes.

## 1. Objects

| Object | What it is | Where |
|---|---|---|
| **Variable** | A physical quantity with one canonical unit (CF standard name when one exists): `discharge`, `sea_level`, `sea_water_practical_salinity` | `variables.json` |
| **Data type** | The shape of a piece of data: kind, time axis, space axis, variables, role (§2) | written inline as signatures; vocabularies in `types.json` |
| **Capability** | *What* can be computed: a hyperedge from a set of typed input ports to a set of typed output ports, with parameters, assumptions and diagnostics | `domains/*.json`, `glue.json` |
| **Method** | *How*: one established procedure for a capability (GEV by L-moments, Bulletin 17C EMA, UTide harmonic analysis), stated as rules, with assumptions and references | `domains/*.json` |
| **Implementation** | A function in an established package that carries out a method in one runtime (`pyextremes.EVA.fit_model`, `extRemes::fevd`) | inside its method |
| **Skill** | An implementation wrapped in HydroClaw's contract (`compute/skills/<id>`, or built by induction), runnable without agent-written code | `compute/skills`, `~/.hydroclaw/skills`, `<project>/.hydroclaw/skills` |
| **Validation case** | Where reference values for a method come from (published check values, package test fixtures, published tables) | inside its method |
| **Dataset** | A source node: produces typed data for a scope, with access protocol, authentication and coverage | `domains/*.json` |
| **Assumption** | A named condition a method relies on, linked to the diagnostic capabilities that test it | `types.json` |
| **Reference** | A citable work (DOI or URL); cited only once verified | `domains/*.json` → `compute/references.bib` |

## 2. Data types

A data type is written as a signature:

```
kind<time,space>[variables]:role
```

| Part | Values |
|---|---|
| `kind` | `series` (values along time), `grid` (values on a spatial grid, optionally along time), `table` (rows of results), `events` (intervals or occurrences), `profile` (values along depth or height), `geometry` (points, lines, polygons), `scalar`, `model` (fitted model or parameters), `figure` |
| `time` | `instant`, `subdaily`, `hourly`, `daily`, `monthly`, `seasonal`, `annual`, `event`, `static` |
| `space` | `point` (one site), `stations` (many sites, long format with a `site` column), `basin`, `region`, `grid`, `profile`, `global` |
| `variables` | ids from `variables.json`, comma-separated |
| `role` | what the values mean when it is not the raw variable: `block_max`, `pot`, `anomaly`, `climatology`, `index`, `return_levels`, `distribution`, `trend`, `changepoints`, `harmonics`, `spectrum`, `eofs`, `pcs`, `residual`, `metrics`, `signatures`, `loads`, `quantiles`, … (`types.json`) |

Examples: daily streamflow at a gage `series<daily,point>[discharge]`; annual maxima `series<annual,point>[discharge]:block_max`; monthly SST field `grid<monthly,grid>[sea_surface_temperature]`; tidal constituents `table<static,point>[sea_level]:harmonics`.

**Matching.** An output satisfies an input port when the kinds are equal and each of time, space and role is equal or left open by the port. The port's variables must also all be among the output's.
- **Open parts.** In a port signature, `*` leaves a part open, and an omitted role accepts any role.
- **Type variables.** `$t`, `$s` and `$v` are bound on first match and must agree across all ports of one capability. This is how one capability serves every variable: `series<daily,$s>[$v]` → `series<monthly,$s>[$v]` aggregates discharge, precipitation or sea level alike.

**Units.** Every port carries its variables in their canonical units. Fetchers and adapters convert at the boundary and record the conversion, so units never enter planning.

**Storage.**
- `series`: CSV with `date` (ISO 8601) and one column per variable (plus `site` for `stations`).
- `grid`: CF NetCDF.
- `table`, `events`: CSV.
- `geometry`: GeoJSON.
- `model`: JSON.
- `figure`: PNG plus PDF.

Column names are the variable ids, so adapters map columns by name.

## 3. Capabilities are hyperedges

```json
"extremes.block_maxima.return_levels": {
  "label": "Return levels from block maxima",
  "family": "extremes",
  "in":  { "x": "series<annual,$s>[$v]:block_max" },
  "out": { "levels": "table<static,$s>[$v]:return_levels", "fit": "model<static,$s>[$v]:distribution" },
  "params": { "return_periods": { "type": "number[]", "default": [2, 5, 10, 25, 50, 100] } },
  "assumptions": ["stationary", "independent", "min_length_20"]
}
```

A capability needs all of its required input ports at once (several datasets or upstream results) and yields all of its outputs at once: a directed hyperedge. Families group capabilities for search and reporting. Port names are the parameter names a skill receives; the first output port is the step's `output_file`, others are `outputs.<port>`.

**Assumptions.**
- A method lists the assumptions it relies on.
- `types.json` maps each assumption to the diagnostic capabilities that test it. For example, `stationary` maps to `trend.monotonic.mann_kendall` and `changepoint.single.pettitt`.
- When a plan includes the method, the planner adds those diagnostics as parallel steps on the same input. The study then reports whether each assumption held.

**Glue** (`glue.json`). These are the variable-generic capabilities that connect the domains:
- temporal aggregation (any statistic);
- block maxima and minima;
- peaks over threshold with declustering;
- climatology and anomalies;
- standardization;
- rolling windows;
- detrending and deseasonalizing;
- gap filling;
- station selection;
- point extraction from grids;
- area-weighted spatial means;
- regridding;
- zonal statistics;
- alignment and merging of series.

Without them, each domain would be an island. With them, a product of one domain becomes the input of another: annual maxima of tide-gauge sea level feed the same extreme-value capability as annual peak discharge.

## 4. Methods, implementations, validation

```json
"gev.lmoments": {
  "capability": "extremes.block_maxima.return_levels",
  "label": "GEV fitted by L-moments",
  "procedure": "Compute sample L-moments with unbiased probability-weighted moments; solve the GEV shape from L-skewness (Hosking's approximation), then scale and location; return levels are GEV quantiles at 1 - 1/T.",
  "assumptions": ["stationary", "independent"],
  "references": ["hosking1990lmoments"],
  "implementations": [
    { "runtime": "python", "package": "lmoments3", "function": "lmoments3.distr.gev.lmom_fit" },
    { "runtime": "r", "package": "lmomco", "function": "lmomco::pargev" }
  ],
  "validation": [ { "kind": "package_tests", "source": "lmomco examples for pargev", "url": "https://cran.r-project.org/package=lmomco" } ]
}
```

- **`procedure`** states the rules the implementation follows, in words. It feeds the manuscript's methods text.
- **`implementations`** name real functions in established packages, pinned at install time. The runtime is `python`, `r`, `node` or `container`.
- **Containers.** A `container` implementation is a model its developers publish as an image (`image`: repository:tag, pinned `@sha256:<digest>`; `size_gb`; `publisher`), for models that no package installs on this machine (NextGen modules, OGGM on Windows). Its library entry is a Python adapter that writes the model's inputs and calls `run_container()`, which uses Docker or Podman, or Apptainer/Singularity on clusters (the image converted once to a `.sif`); the step folder is the only mount, the network is off unless the model downloads its own reference data, and the image digest goes into the run record. Images come only from the developers' own registry organisation or their repository's Dockerfile. A container always ranks below an installable package (§6), and its image is pulled only when a chosen step runs. A method with no installable implementation is a *hole*. Holes are filled by induction:
  1. register the package or repository;
  2. index it;
  3. draft the input mapping from the function's signature;
  4. build the adapter;
  5. validate it;
  6. promote it.
- **`validation`** says where the reference values come from. Its `kind` is one of:
  - `check_values`: published check values, e.g. TEOS-10;
  - `package_tests`: the package's own test fixtures;
  - `published`: a published table or product;
  - `cross_implementation`: agreement between two independent implementations.

  The coverage benchmark builds one task per validation case.

## 5. Datasets

```json
"noaa-coops-msl-monthly": {
  "label": "NOAA CO-OPS monthly mean sea level",
  "provider": "NOAA CO-OPS",
  "produces": { "msl": "series<monthly,point>[sea_level]" },
  "scope": ["station"],
  "coverage": { "space": "U.S. and territories tide gauges", "time": "1850–present" },
  "access": { "protocol": "rest", "url": "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter", "auth": "none" },
  "fetch": "fetch.coops"
}
```

Datasets are the sources of plans. A dataset is usable when its `scope` keys are set in the study and its `auth` is `none` or a credential HydroClaw detected. HydroClaw never asks for or enters credentials. Datasets registered in a project (local files) are sources too, typed by the `produces` given at registration.

## 6. Planning: hyperpath search

Given a goal and a study scope, the planner finds the cheapest B-hyperpath: a set of capability steps in which every required input port is met. Each port is met either by a dataset or by an earlier step's output. The goal is one of:
- a capability, e.g. `extremes.block_maxima.return_levels`;
- a type, e.g. `table<static,point>[sea_level]:return_levels`.

**Search.**
1. Start from the goal and chain backward over producers that unify with it.
2. Memoize by goal signature and break cycles.
3. Stop at a depth of 8 steps.

**Step cost** depends on the best implementation of the capability:
- 1: validated skill
- 2: other skill
- 3: package, ready
- 4: package, installs on first use
- 5: container, image on this machine
- 7–10: container, image pulled on first use (7 plus its download size in GB, up to 3)
- 6: induced and not yet validated
- 20: hole

**Dataset cost** depends on where the data comes from:
- 0: registered in the project
- 1: open catalog dataset
- 4: needs a detected credential

**Result.** The planner returns the chosen path and, for each step, the next-best alternatives. Assumption diagnostics are added to the path. Holes are listed, with candidate packages where the graph names them.

The resulting step list is the same as a recipe's. Recipes are saved hyperpaths that a user confirmed, so a confirmed plan becomes a reusable workflow in the user or project layer.

## 7. Layers

Like skills and recipes, the graph has three layers:
- core: `compute/graph`
- user: `~/.hydroclaw/graph`
- project: `<project>/.hydroclaw/graph`

Each layer may add variables, capabilities, methods, implementations, datasets and references. Earlier layers win on id clashes. In addition, each skill joins the graph as an implementation of the capabilities its manifest declares.

Proposed capabilities live in the project layer. The `propose_capability` tool writes them there, marked `"status": "proposed"`, once they pass the lint and the contribution rules (§9). They enter the core layer by pull request ([CONTRIBUTING.md](../../CONTRIBUTING.md)).

## 8. Provenance graph

The method graph describes what can be done. Each project's provenance graph records what was done, in W3C PROV terms:
- **Entities:** data files, with type signatures and content hashes.
- **Activities:** runs, each with a skill, method, implementation and version, parameters, and start and end times.
- **Agents:** the model and the user.

Activities `used` entities. Entities `wasGeneratedBy` activities, and activities were `wasAssociatedWith` agents. Every number in a manuscript traces through these links to a dataset and a method.

## 9. Checks

`node scripts/check-graph.mjs` loads all layers and reports the following.
- **Referential errors:**
  - unknown variables, kinds, roles, assumptions, capabilities or references;
  - ports that do not parse;
  - methods without implementations;
  - capabilities without methods.
- **Connectivity:**
  - which capabilities can be reached from open datasets (forward closure: a hyperedge fires when all of its required inputs are reachable);
  - capabilities that are unreachable;
  - per-domain counts.

**Contribution rules** apply to new capabilities, methods and variables (`checkContribution` in `server/utils/graph.js`; listed in [CONTRIBUTING.md](../../CONTRIBUTING.md)):
- `--since <git ref>` checks what was added since that ref; CI runs it on every pull request against the base branch.
- `--project <path>` loads that project's layer and checks its proposals.

The rules require named input variables (generic inputs only in transforms that pass the variable through), a producer for every input variable or a `needs_data` note, bound output type variables, and for each method a procedure, a reference and a validation source.

`node scripts/check-graph.mjs --verify-refs` resolves every DOI via Crossref and lists references whose titles do not match. A reference enters `compute/references.bib` only after this check.

## 10. Method curation: retrieval over sources

A hole (§4) is filled from code that already exists: a paper's repository, a package, a local folder, a HydroApps listing. Filling it is retrieval followed by curation, not an edge the agent draws. The graph node defines what is wanted; HydroClaw retrieves and ranks candidates against it; the agent confirms one; validation decides whether it is used. Each step leaves a record. Implementation: `compute/skills/_shared/index_source.py` (cards), `server/utils/curation.js` (retrieval and scoring), `server/utils/induction.js` (sources, adapters, validation).

**Corpus.** Sources are pinned snapshots in `~/.hydroclaw/sources/<id>`:

| Kind | Pinned by | Registered with |
|---|---|---|
| Git repository | commit | `register_source {url}` |
| Local folder | commit, or a content hash when uncommitted | `register_source {path}` |
| PyPI package | exact release | `register_source {package}` |
| HydroApps listing | listing version | `register_source {hydroapp}` |

A source never changes after it is pinned, so a skill built from it always runs the same code.

**Method cards.** The indexer reads code without running it and writes one card per public function (Python files and notebook code cells; R and JavaScript by pattern). A card holds:
- the qualified name and signature, with each parameter's annotation and default;
- the parameter and return descriptions from its docstring (numpydoc or Google style), which carry units;
- the references it cites (DOIs, author and year), plus those of its module and of the source's README or CITATION.cff;
- whether the source's own tests call it;
- the module's third-party imports, and the source's licence and declared requirements.

**Query.** The query comes from the node, not from the agent: the capability's label, id and family; the labels and procedures of its methods; the variables of its ports with their aliases (`discharge`: flow, streamflow, Q); and the roles of its outputs. The agent may add words. Retrieving for a method narrows the query and the references to that method.

**Score.** Each card gets s = 0.5·L + 0.3·T + 0.2·E.
- **L, relevance.** BM25 of the card text against the query, divided by the best card's score (or by 0.15 of a perfect match when every card is weak, so a weak corpus is not inflated).
- **T, type fit.** Each required input port is bound to a distinct data parameter: by kind (`series`, `grid`, `table`, `geometry`, from the annotation and docstring), by variable (parameter name and description against the variable lexicon), and by role words (obs, reference ↔ sim, pred, product). Ports that name a role choose first. The return value is matched to the first output port by kind and role. T = 0.7·(mean port score) + 0.3·(output score).
- **E, evidence.** The card cites a reference of the node's methods: by DOI +0.5, by author and year +0.3. The package is an implementation the graph already names +0.3. The source's tests call it +0.15. Its parameters are documented +0.1. The source has a licence +0.1. E is capped at 1.

**Admission.** A card is dropped when no parameter can carry a required port (T = 0), or when L < 0.15 and E < 0.3 (it shares only incidental words with the node). An empty result says the corpus lacks the method; the answer is to register the code that has it, not to write the method.

**Candidates.** `retrieve_methods {capability | method}` returns the top k cards. Each comes with its three scores, the port-to-argument bindings, the query terms it matched, its evidence, and a ready `register_skills` entry whose inputs are drafted from the signature with each bound argument renamed to its port. HydroApps listings for the same node are listed separately with the terms they share with the query; a listing is registered as a source before its functions are ranked.

**Curation record.** `register_skills` re-scores the chosen function against its capability and stores the result in the skill manifest as `curation`: score, the three components, port bindings, evidence and any warning. With `source` (origin, commit, module, function, line, licence) this says what was integrated, from where, and why. The manuscript's software section and `describe_capability` read it.

**Lifecycle.**

| Status | Meaning | Step cost (§6) |
|---|---|---|
| induced | adapter built, curation recorded | 6 |
| validated | reproduces published or reference values within tolerance (`set_references`, `validate_skill`) | 1–2 |
| promoted | copied to the user layer for other studies | as validated |

Only validated skills are cited as reproducing a method. Induced skills can be planned and run, but they are labelled as unvalidated wherever their numbers appear.

## 11. Models and steering

A simulation model is a method whose parameters are its settings. A HydroApps container states those settings in an input contract (`find_apps {slug}`): for each one, the path in `config.json`, its type, default, unit, range or options, and the data files the model ships with. Steering a model means running it with settings changed within that contract. A scenario sweep is a plan step with `forEach` over settings. Calibration and validation periods are settings. Each run is a provenance activity whose parameters record the full setting diff against the published defaults, so two runs differ only where their records say they do. A model registered from a repository instead (`register_source`) exposes its entry function's parameters the same way, through its card.
