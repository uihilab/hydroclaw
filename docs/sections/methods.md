# Methods

**Methods** is HydroClaw's library of what it can compute. It shows the method graph (every capability, its methods, the packages that implement them, and the assumption checks that go with them), which methods actually run on this instance, and the procedures agents follow. It is also where you add a capability. The planner, tool search, and the agent all read the same graph; [Method graph](../guide/method-graph.md) in the Guide explains how it is built and used.

## The tabs

A line beside the tabs says what each one holds. On **Method graph** and **Runnable methods**, a selector at the top right (**Built in and this instance**, or a study) also shows what one study added.

### Method graph

- **The counts.** Capabilities, methods, implementations, packages, datasets, and references in the graph.
- **The list.** A search box ("Search capabilities (e.g. return level, tide, SPI)") and the capabilities grouped by domain. Each row shows the capability's label and id, how many methods it has, and how many are still open (no implementation yet). Capabilities added on this instance or in a study are marked *this instance* or *this study*, and *proposed* until they are in the shared graph.
- **The map.** The whole graph, zoomable: capabilities by domain, linked where one's output fills another's input. Use **+**, **−**, and **Fit**, scroll to zoom, drag to pan, and select a capability to focus on it (**Recenter**, **Whole graph**). **Any-series links** shows links between capabilities that accept any time series.
- **A capability.** Selecting one shows:
    - **Inputs and uses**: the datasets and transforms that feed it, and the assumption checks and analyses that use its output.
    - **Inputs** and **Outputs**: its typed data signatures (a data source has no inputs).
    - **Assumptions and their checks**: what each method assumes and the diagnostic that tests it.
    - **Methods**: for each, when to use it, its procedure, its implementations (package and function), what it was checked against, and its references. A method without an implementation is marked as such.
    - Guidance, when written: **Not in the graph yet**, **Checks**, **Reporting**, and **Pitfalls**.

### Add a capability

Adds a capability to the graph, for every study on this instance or for one study.

- **Save to**: **This instance (every study)** or **One study**. The file it will be saved in is shown.
- **Draft it with the agent**: describe the capability, choose a study, and select **Send to the study's agent**. The study opens with the request ready to send.
- **Or write it here**: the domain and family, the capability id and label, its inputs and outputs, a method (id, label, procedure), its reference (key, DOI or URL, citation), an optional implementation (Python, R, or JavaScript package and function), where its reference values come from, and any new variables.
- **Check** tests the entry without saving it; **Save** saves it. Entries are saved only when they pass the graph's checks and the contribution rules. [Adding capabilities](../guide/adding-capabilities.md) walks through an example, including how to share one upstream.

### Runnable methods

What runs on this instance, by domain and capability: package calls, library scripts, and skills, each with its runtime, packages, inputs, and whether it has been tested against reference values. **Only capabilities that run** (on by default) hides the rest. A capability's view also lists its methods that do not run yet, and **Open in the method graph** jumps to its entry.

### Agent procedures

The written procedures agents follow: the writing and review procedures (manuscript writing, paper review, replication), one per domain, and one per capability. Each shows what runs it, or the capabilities it routes to, followed by its text. Capabilities with no tool yet are marked.

## How to explore it

1. **Find a capability.** Search the list or select it on the map, then read its methods, checks, and guidance.
2. **See what a study added.** Pick the study in the selector.
3. **See what can run.** Open **Runnable methods**, choose a capability, and select **Open in the method graph** for its full entry.
4. **Fill a gap.** Use **Add a capability**: draft it with a study's agent, or write it in the form, **Check** it, and **Save** it.

## Where it is stored

- The built-in graph is `compute/graph/` in the repository.
- Capabilities added for every study go to `~/.hydroclaw/graph/domains/<domain>.json`; for one study, to `<study>/.hydroclaw/graph/domains/<domain>.json`.
- Agent procedures are `skills/` in the repository; capability procedures are generated from the graph.
