# Adding capabilities

When the [method graph](method-graph.md) lacks something you need, you can add it on your own instance. A new capability is checked against the same rules as a contribution to HydroClaw and saved only when it passes. The planner can use it at once.

There are three places a capability can live:

| Layer | File | Who sees it |
|---|---|---|
| Project | `<study>/.hydroclaw/graph/domains/<domain>.json` | One study |
| User | `~/.hydroclaw/graph/domains/<domain>.json` | Every study on this instance |
| Core | `compute/graph/domains/<domain>.json` | Everyone, after a pull request |

Ids must be new: an id that already exists in an earlier layer is refused, because earlier layers win on clashes.

## Route A: ask the agent in a study

1. Open the study and send the agent a request, for example: "Add a capability for the Richards-Baker flashiness index from daily discharge, with Baker et al. (2004) as the reference."
2. The agent checks that the graph does not have it already (`find_tools`, `describe_capability`), drafts the entries, and calls `propose_capability` through `hydro` with `dry_run: true`.
3. It fixes every error the check returns, then calls `propose_capability` again without `dry_run`.
4. The entries are written to the study's project layer with `"status": "proposed"`. The agent can now build a plan with the new capability as its goal.

You can start the same request from **Methods** → **Add a capability** → **Draft it with the agent**: choose a study, describe what you need, and select **Send to the study's agent**. The request opens in that study's agent with these steps spelled out.

A capability in a project layer is used in that study's plans. On the Methods page, pick the study in the selector at the top right to see it, marked *this study*; the **Choose an analysis…** list shows only the core and user layers.

## Route B: add it for every study on this instance

- **With the form.** Open **Methods** → **Add a capability**, choose **This instance (every study)** under **Save to**, and fill in **Or write it here**. Inputs and outputs take one port per line as `name: signature`; add `(optional)` at the end of a line for an optional input. Select **Check** to run the rules without saving, then **Save**.
- **With the agent.** Ask it to call `propose_capability` with `"layer": "user"`.
- **By hand.** Write `~/.hydroclaw/graph/domains/<domain>.json` in the format below, run `node scripts/check-graph.mjs` from the install folder to lint all layers, and restart the server, which caches the graph.

## What the checks require

**Capability**
- A dotted lower-case id (`streamflow.flashiness`), a label, and a family that exists in its domain, or a new family under `families`.
- Inputs that name their variables (`series<daily,$s>[discharge]`, not `series<daily,$s>[$v]`). A generic input is accepted only when its variable passes through to an output.
- Every variable of a required input is produced by some dataset or capability, directly or through a shared transform. If nothing produces it yet, say what would in `needs_data`.
- Type variables in an output (`$s`, `$v`) are bound by an input. Kinds, time steps, spaces, roles, variables, and assumptions must all be known to the graph.
- At least one method.

**Method**
- A label and a `procedure` of at least 15 words that states the rules the method follows.
- At least one reference, defined in the same proposal (`doi` or `url`, plus `cite`) or already in `compute/references.bib`.
- At least one `validation` entry with a `source` and a `kind` of `check_values`, `package_tests`, `published`, or `cross_implementation`.
- Implementations, if given, need `runtime` (python, r, node, julia, or matlab), `package`, and `function`. A method without one is accepted with a warning: it stays a hole until a package function or an induced skill fills it.

**Variable** (when you add one): a lower-case id, a label, and canonical units in UDUNITS form (`m3 s-1`, or `1` when dimensionless). Give the CF standard name in `cf` when one exists.

## Worked example

These are the arguments of a `propose_capability` call (sent as `hydro` with `{"tool": "propose_capability", "args": …}`). It adds the Richards-Baker flashiness index to the `hydrology` domain of one study. Daily discharge comes from the USGS daily-discharge dataset already in the graph, so no `needs_data` is needed.

```json
{
  "project_path": "/home/you/HydroClaw/flashiness-study",
  "domain": "hydrology",
  "capabilities": {
    "streamflow.flashiness": {
      "label": "Richards-Baker flashiness index per gage",
      "family": "streamflow",
      "in": { "file": "series<daily,$s>[discharge]" },
      "out": { "file": "table<static,$s>[discharge]:index" },
      "params": { "year_start_month": { "type": "integer", "default": 10 } },
      "assumptions": ["complete"]
    }
  },
  "methods": {
    "flashiness.richards_baker": {
      "capability": "streamflow.flashiness",
      "label": "Richards-Baker flashiness index (Baker et al.)",
      "procedure": "For each year, sum the absolute day-to-day changes in mean daily discharge and divide by the sum of mean daily discharge over the same days. Report the annual index values and their mean over the record. The index is zero for constant flow and grows as flow changes faster relative to its volume.",
      "references": ["Baker2004"],
      "validation": [
        { "kind": "published", "source": "Richards-Baker index values for Midwestern U.S. streamgages reported in Baker et al. (2004)" }
      ]
    }
  },
  "references": {
    "Baker2004": {
      "doi": "10.1111/j.1752-1688.2004.tb01046.x",
      "cite": "Baker, D. B., Richards, R. P., Loftus, T. T., & Kramer, J. W. (2004). A new flashiness index: Characteristics and applications to midwestern rivers and streams. Journal of the American Water Resources Association, 40(2), 503-522."
    }
  },
  "dry_run": true
}
```

The check passes with one warning: the method has no implementation. Until one exists, the planner lists `streamflow.flashiness` as a missing capability. Fill it by adding an implementation entry, `{ "runtime": "python", "package": "<package>", "function": "<module.function>" }`, that names a real function in an established package, or by inducing one from code (see [Agents](agents.md#inducing-a-missing-method)). Run `node scripts/check-graph.mjs --verify-refs` to resolve the DOI against Crossref before the reference is cited.

To save it for every study instead, add `"layer": "user"`. The tool still takes `project_path`, but the entries go to `~/.hydroclaw/graph/domains/hydrology.json`.

## Route C: share it upstream

`CONTRIBUTING.md` in the repository describes three routes:

1. Open an issue with the **Capability proposal** form: what it computes, its inputs and outputs, at least one method with a reference, and where reference values come from.
2. Propose it from a study (Route A), try it on real data, then share the result.
3. Open a pull request that adds the entries to `compute/graph/domains/<domain>.json`, without the `status` field. New variables go in the domain file or `variables.json`; new references go in the domain file.

Before a pull request, run from the install folder:

```bash
node scripts/check-graph.mjs --project /path/to/study   # a study's proposals
node scripts/check-graph.mjs --since origin/main        # what you added to the core graph
node scripts/check-graph.mjs --verify-refs              # resolve DOIs on Crossref
```

A reviewer checks that the capability does not duplicate an existing one under another name, that its types fit the neighbouring capabilities (the **Inputs and uses** graph shows them), that the references say what the procedure says, and that the validation source exists.
