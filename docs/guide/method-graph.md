# Method graph

Everything HydroClaw can plan with is data in the method graph (`compute/graph/`): what kinds of data exist, what can be computed from what, by which methods, in which packages, checked against which reference values, and from which datasets. The planner, tool search, the gap list, induction, and the benchmark all read this one graph.

## What is in the graph

| Object | What it is | Example |
|---|---|---|
| Variable | A physical quantity with one canonical unit | `discharge` (m3 s-1) |
| Data type | The shape of a piece of data | `series<daily,point>[discharge]` |
| Capability | *What* can be computed: typed inputs to typed outputs | `frequency.flood.annual` |
| Method | *How*: one established procedure for a capability, with references | GEV fitted by L-moments |
| Implementation | A function in an established package that carries out a method | `lmomco::pargev` |
| Dataset | A source of typed data, with coverage, access, and authentication | USGS daily mean discharge |
| Assumption | A condition a method relies on, linked to the checks that test it | `stationary`, tested by a trend test and a change-point test |
| Reference | A citable work with a DOI or URL | Hosking (1990) |

### Data types

A data type is written `kind<time,space>[variables]:role`. Kinds include `series`, `grid`, `table`, `events`, `geometry`, and `model`; time runs from `subdaily` to `annual` and `static`; space includes `point`, `stations`, `basin`, `region`, and `grid`. The role says what the values mean when they are not the raw variable, for example `block_max` or `return_levels`. Annual peak flows are `series<annual,point>[discharge]:block_max`.

A port written with `$v` or `$s` is open: `series<daily,$s>[$v]` takes any daily series at any place. Such a port is *generic*. Shared transforms (aggregation, block maxima, anomalies, gap filling, regridding, and others in `glue.json`) use generic ports, which is how one domain's output becomes another domain's input.

### Methods, implementations, and validation

Each method states its `procedure` (the rules it follows, in words; this text feeds the manuscript's methods section), its references, its implementations, and its `validation`: where reference values come from (`check_values`, `package_tests`, `published`, or `cross_implementation`). A method with no implementation is a *hole*.

## The Methods page

Open **Methods** in the header. It has four tabs:

- **Method graph**: browse capabilities and their neighbours.
- **Add a capability**: write one by hand or send a request to a study's agent (see [Adding capabilities](adding-capabilities.md)).
- **Runnable skills**: implementations wrapped so a plan step runs them directly, grouped by where they live, with their capabilities and validation status.
- **Agent procedures**: the instructions the agent reads (see [Agents](agents.md#three-kinds-of-method-knowledge)).

### Browsing the graph

1. The chips at the top count capabilities, methods, implementations, packages, datasets, and references.
2. Type in **Search capabilities (e.g. return level, tide, SPI)** to filter by id, label, or family.
3. Open a domain in the list. Each row shows the capability, its id, its number of methods, and, in red, how many methods are still open (no implementation).
4. Select a capability to see its detail.

The detail shows the domain and family, then:

- **Inputs and uses**, a graph one step each way (described below).
- **Inputs** and **Outputs**: the typed ports. A capability with no inputs is a data source.
- **Assumptions and their checks**: each assumption and the capabilities that test it.
- **Methods**: each with its procedure, implementation chips, "Checked against:" (the validation source), and "References:". A method with no implementation is marked **no implementation yet**.

### The "Inputs and uses" graph

The graph has four columns: **Data**, **Inputs from**, **Capability**, and **Checks and uses**. Links are drawn only where the types name the same variables. Select a node that is a capability to move to it.

| Legend | Meaning |
|---|---|
| Dataset | A catalog dataset that produces an input directly |
| Shared transform | A transform from `glue.json` that feeds an input (dashed link) |
| Method step | Another capability whose output feeds an input |
| Assumption check | A capability that tests one of this capability's assumptions (dashed link) |
| Downstream use | A capability that takes this capability's output |
| Missing | A gap: no source, or no implementation |

Some nodes carry their own tag:

- **Dataset, transformed**: a dataset that holds the variables in another form and reaches this capability through a shared transform.
- **Generic input** ("Any series", "Any grid", …): the input is open on every variable, so any series fills it; one node stands for all producers.
- **Generic use** ("N generic analyses"): analyses that take any series, grouped into one node. The list **Generic analyses that also accept its output** under the graph names them.
- **No source in the catalog**: no dataset or capability in the graph produces this input, so the planner cannot reach this capability from data.

The capability node itself is drawn as **Missing** when none of its methods has an implementation.

The Methods page shows the built-in graph and your instance's user layer. To include what one study added, pick the study in the selector at the top right of **Method graph** or **Runnable skills**; added capabilities are marked *this instance* or *this study*, and *proposed* until they are in the shared graph.

## How the planner uses the graph

When you build a plan from a capability (or the agent passes a goal to `plan_study`), the planner searches backward from the goal for the cheapest set of steps in which every required input is met, either by a dataset or by an earlier step. It stops at a depth of eight steps.

Each step costs according to its best implementation: 1 for a validated skill, 2 for another skill, 3 for a package that is ready, 4 for a package that installs on first use, 6 for an induced skill not yet validated, 10 when the runtime is not installed, and 20 for a hole. A dataset costs 0 when registered in the study, 1 when open, 4 when it needs a credential HydroClaw detected, and 50 when that credential is missing, so the planner avoids it.

The planner then adds the checks for each method's assumptions as parallel optional steps on the same input, lists the next-best alternatives for each step, and lists holes with candidate functions from registered sources. A dataset is used only when its scope keys are set in the study (see [Data](data.md#scope-keys)).

Recipes are saved plans: a confirmed plan can be stored with `save_recipe` and reused (see [Tips](tips.md#recipes)).
