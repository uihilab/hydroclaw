# Contributing to HydroClaw

HydroClaw is useful in proportion to its method graph: the capabilities it can plan with, the established methods behind each one, and the data that feeds them. Most contributions add to that graph. Code changes follow the usual pull-request route (see Development below).

## Proposing a capability

A capability is *what* can be computed: typed inputs to typed outputs, for example tidal harmonic analysis from an hourly sea-level series. It holds one or more *methods* (*how*: an established procedure with references, package implementations and a source of reference values). The format is specified in [compute/graph/README.md](compute/graph/README.md) §2–5.

There are three routes, from least to most work.

1. **Open an issue** with the *Capability proposal* form. Describe what it computes, its inputs and outputs, at least one method with a reference, and where reference values for checking it come from. A maintainer or contributor turns it into graph entries.
2. **Propose it from HydroClaw.** In a project, ask the agent to add the capability. It calls the `propose_capability` tool, which checks the entries against the rules below and, when they pass, writes them to the project layer (`<project>/.hydroclaw/graph/domains/<domain>.json`, marked `"status": "proposed"`). The planner can use the capability in that project at once, so it can be tried on real data before it is shared.
3. **Open a pull request** that adds the entries to `compute/graph/domains/<domain>.json` (and new variables to the domain file or `variables.json`, new references to the domain file). A proposal from route 2 is copied over without its `status` field.

### What a new capability must state

The graph lint applies to everything; these rules apply to new capabilities, methods and variables, and CI checks them on every pull request.

**Capability**
- A dotted lower-case id (`sst.marine_heatwaves`), a label, and a family that exists in its domain (or a new family in the same pull request).
- Inputs that name their variables: `series<daily,$s>[sea_surface_temperature]`, not `series<daily,$s>[$v]`. A generic input is accepted only when its variable passes through to an output, as in a reprojection or a resampling.
- For each required input, every variable it names is produced by some dataset or capability in the graph. If no source exists yet, say what would supply it in `needs_data` (for example `"needs_data": "daily SST, e.g. NOAA OISST v2.1"`); the method graph shows the gap.
- Type variables in an output (`$v`, `$s`, …) are bound by an input.
- At least one method.

**Method**
- A label and a `procedure` that states the rules the method follows, in a few sentences. This text feeds the methods section of manuscripts.
- At least one reference. A reference needs a DOI or URL; references without a DOI are checked by hand before they are cited.
- At least one `validation` entry naming where reference values come from: `check_values` (published check values), `package_tests` (the package's test fixtures), `published` (a published table or product) or `cross_implementation` (agreement of two independent implementations).
- Implementations name a real function in an established package (`runtime`, `package`, `function`). A method without one is accepted as a hole, to be filled by a package function or an induced skill.

**Variable**
- A lower-case id, a label, and canonical units in UDUNITS form (`m3 s-1`; `1` when dimensionless). Give the CF standard name in `cf` when one exists.

### Checking before you submit

```bash
node scripts/check-graph.mjs --since origin/main
```

This runs the graph lint over all layers and the rules above over everything added since `origin/main`. For proposals in a project layer:

```bash
node scripts/check-graph.mjs --project /path/to/project
```

Resolve every DOI against Crossref before a reference is cited:

```bash
node scripts/check-graph.mjs --verify-refs
```

### Review

A reviewer checks that the capability is not a duplicate of an existing one under another name, that the types fit the neighbouring capabilities (the method graph page shows its inputs and uses), that the references say what the procedure says, and that the validation source exists. Capabilities enter the shared graph without a `status` field.

## Adding data sources and implementations

- **Datasets** follow [compute/graph/README.md](compute/graph/README.md) §5: what they produce (typed), their scope keys, coverage, access URL and authentication, and the `fetch` capability that downloads them. HydroClaw never asks for or stores credentials.
- **Implementations of existing methods** are added to the method's `implementations`. Code that is not in a package can be brought in by induction (register the source, map its inputs, validate against reference values, promote), described in §10 of the graph README.
- **Compute skills** live in `compute/skills/<id>/` with a `skill.json` manifest; see [CLAUDE.md](CLAUDE.md) for the conventions.

## Development

- Frontend: React and Vite (`src/`). Backend: Express (`server/`). MCP server: `core/src/mcp_server.ts`.
- Checks: `npm run typecheck`, `cd core && npx tsc --noEmit -p .`, `node --check <file>` for server modules, `node scripts/check-graph.mjs`. The server serves `dist/`, so run `npm run build` after frontend changes.
- [CLAUDE.md](CLAUDE.md) describes the layout and conventions.
