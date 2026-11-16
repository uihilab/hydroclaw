# HydroClaw user guide

HydroClaw sits between a language-model agent and hydrological compute tools. The agent scopes the question, chooses methods, and explains results. HydroClaw fetches the data, runs established methods in isolated Python and R package environments, on this computer or on a compute node, records the provenance of every number, and assembles the manuscript from the run records.

HydroClaw is an Express server and a React web app. You open it in a browser, create a study, and work through it on the Study page. The agent is docked on the right and acts only when you send it a message.

## What a study is

A study is the work behind a research outcome including questions, location, and period. A study can cover several places at once (domains in its scope, and plan steps that run for each). Each study is a folder under the studies folder (`~/HydroClaw` by default). The folder holds data, plan, run records, figures, and drafted manuscript, so the Study page and the agent always read the same state.

## How a study flows

The Study page has five stages. Each stage shows a status mark, and the **Next** bar at the top of the page names the next action.

1. **Scope.** On the map, a point or a region; through the agent, also stations of any network  and several domains in one study, each question naming the places it uses. Confirm the scope; the planner uses it to pick data and check coverage.
2. **Data.** The plan lists the data it will fetch. Files already available are registered in place and never copied.
3. **Analysis.** Choose an analysis (a ready-made recipe or any capability of the method graph) and build the plan. The plan holds the data steps, transformations required, analysis method, and checks of the method's assumptions. Run the whole plan in one call; unchanged steps reuse cached results.
4. **Results.** Key numbers, figures, and quality checks, each traced to a run record in `.hydroclaw/runs/`.
5. **Manuscript.** HydroClaw writes `Reporting/paper/manuscript.qmd` from the run records and includes study area, data, methods with parameters and references, results, and data and software availability. The agent writes only the narrative sections (abstract, introduction, discussion, conclusions), then reviews the paper against the evidence. This is **NOT** meant to be a final manuscript and the responsibility on the outcomes needs to be thoroughly verified by the user.

## Sections of the app

The header has these sections:

| Section | What it holds |
|---|---|
| [Studies](sections/studies.md) | A map of your studies, a table with each study's stage and next step, and **New study** |
| [Methods](sections/methods.md) | The method graph, a form to add a capability, runnable methods, and agent procedures |
| [Literature](sections/literature.md) | Recent papers from EarthArXiv, HESS, WRR, and USGS Publications |
| [Benchmark](sections/benchmark.md) | Settings, data, task checks, run queue, and results; each run is a HydroClaw study |
| Docs | This guide |
| [Settings](sections/settings.md) | Agent providers, the studies folder and theme, the machine's environment, compute nodes, messaging, and the commit identity and GitHub connection for study version history |

Inside a study, a second bar has **Study**, **Data sources**, and, under **Workbench**, **Files**, **Shell**, **Versions**, and **Compute** (the nodes registered in Settings → Compute).

## Pages in this guide

| Page | What it covers |
|---|---|
| [Getting started](guide/getting-started.md) | Install, run, sign in to an agent provider, create a first study, first conversation |
| [Studies](guide/studies.md) | The Study page stage by stage: scope, plan, running, results, checks, decisions, manuscript |
| [Method graph](guide/method-graph.md) | Capabilities, methods, implementations, datasets, the Methods page, how the planner uses the graph |
| [Adding capabilities](guide/adding-capabilities.md) | Adding a capability for one study or for every study, and sharing it upstream, with a worked example |
| [Data](guide/data.md) | Datasets, scope keys, fetching, registering your own files, credentials |
| [Agents](guide/agents.md) | Providers, the agent tools, agent procedures versus runnable skills, inducing a missing method |
| [Messaging](guide/messaging.md) | Working with a study's agent from Discord, Telegram, Slack or WhatsApp: setup, commands, approvals |
| [Compute nodes](guide/compute.md) | Registering an SSH machine or a Slurm cluster, placing plan steps on it, what it cannot do |
| [Containers](guide/docker.md) | Models that run in published images (Docker, Podman, Apptainer), on this computer or a cluster, and running HydroClaw itself with Docker Compose |
| [Security](guide/security.md) | What HydroClaw protects and what it does not: network, sessions, agents, compute nodes, residual risks |
| [Token use](guide/tokens.md) | How HydroClaw keeps agent tokens low, budgets per study and stage, and where usage is shown |
| [Tips](guide/tips.md) | Phrasing goals, re-running, budgets, recipes, provenance, file locations, common errors |

## A typical first session

1. Start HydroClaw and sign in to an agent provider in Settings → **Agent**.
2. On **Studies**, select **New study** and name it.
3. On the Scope stage, click the place on the map (or draw a region) and set the period, then select **Confirm scope**. The agent can set a scope with several stations or domains from one message.
4. On the Analysis stage, choose **Flood frequency at a stream gage** under **Choose an analysis…**, select **Build plan**, review the steps, and select **Run plan**.
5. Read the numbers, figures, and checks on the Results stage.
6. On the Manuscript stage, select **Assemble**, then ask the agent to write the open sections and review the paper.

## Principles that shape the app

- **The agent does not compute.** All analysis runs through HydroClaw's tools, never through scripts the agent writes and runs in a shell.
- **Numbers come from run records.** The agent quotes numbers only from tool results and names the run record.
- **Methods are established and checked.** Each method names its references and where its reference values come from. A method HydroClaw cannot run yet is shown as missing, not improvised.
- **Credentials stay with you.** HydroClaw checks whether data credentials exist on the machine; it never asks for, reads, or stores them.
- **Tokens are spent on thinking, not on computing.** Plans run as one pipeline, tool replies are compact, instructions load on demand, and every study has a token budget; see [Token use](guide/tokens.md).
- **Isolated package environments, not sandboxes.** Python packages install into `compute/.venv` and R packages into `compute/.Rlib`, never into your global environments. Analysis code runs with your account's permissions; see [Security](guide/security.md).
