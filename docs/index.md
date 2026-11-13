# HydroClaw

**Agentic hydrology and environmental workflows, with provenance and reliability.**

HydroClaw sits between language-model agents and hydrological compute tools. The agent scopes the question, chooses methods and explains results; HydroClaw fetches the data, runs established and validated methods in private environments, records the provenance of every number, and assembles the manuscript from the run records.

![The study page: questions with the state of their plans and runs, the next step, token use against the study's budget, and the agent docked beside the study.](images/study.png)

## How a study works

A study is the work behind one paper: its questions, the places it covers and their periods. Its folder (under `~/HydroClaw` by default) holds the data, the run records and the manuscript. The Study page takes it through five stages:

1. **Scope.** The places and the period: a point or a region on the map, or, through the agent, stations of any network (stream gages, tide gauges, wells, buoys) and several domains in one study.
2. **Data.** Open datasets that cover the scope are listed with their access needs; files you already have are registered in place.
3. **Analysis.** A plan is built over the method graph: data, transforms, the analysis method, and the diagnostics that test its assumptions. The plan runs in one call, and unchanged steps are served from the cache.
4. **Results.** Tables, figures and assumption checks, each traced to its run record.
5. **Manuscript.** The study area, data, methods and results are written from the run records; the author approves each section and writes the rest.

![The plan of one question: datasets on the left, methods from the method graph in the middle, figures and checks on the right.](images/plan.png)

A study with several places gets a question that compares them. Its figures are drawn by a skill from the recipe's figure specifications, so the agent writes no script for them.

![Figures that compare the places of a study on shared axes, with the study map and data coverage.](images/comparison.png)

## The method graph

Everything HydroClaw can plan with is data in `compute/graph/`: variables, typed capabilities (hyperedges between data types such as `series<daily,point>[discharge]`), methods with their procedures, implementations in established packages, validation cases and references, datasets with access and coverage, and assumptions linked to the diagnostics that test them. Planning is a search for the cheapest path from available data to the requested output.

![The Methods page: one capability with the datasets and transforms that feed it, and the assumption checks and analyses that use it.](images/method-graph.png)

## Quick start

Requirements: [Node.js](https://nodejs.org/) 20 or later (22 LTS recommended), Python 3.10 or later, and optionally R, Docker and Quarto.

```bash
git clone https://github.com/uihilab/hydroclaw.git
cd hydroclaw
npm install
cp .env.example .env
node scripts/setup-python-env.js
npm run dev
```

Open `http://localhost:5200` (or the port set in `.env`). Then follow [Getting started](guide/getting-started.md), or open the [example study](example-study.md) to see a finished one.
