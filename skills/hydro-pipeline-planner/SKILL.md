---
name: hydro-pipeline-planner
description: Guides the user through an interactive conversation to define their hydrology research project pipeline.
version: 1.0

inputs:
  - id: existing_pipeline
    label: Existing Pipeline State
    type: directory
    required: false
    formats: [JSON]
    description: Existing pipeline configuration files if modifying an active project.

outputs:
  - id: pipeline_docs
    label: Pipeline Documents
    path: .pipeline/docs/
    format: JSON
    description: Generated research brief.
  - id: pipeline_tasks
    label: Pipeline Tasks
    path: .pipeline/tasks/
    format: JSON
    description: Generated tasks list.

creates_directories:
  - .pipeline/
  - .pipeline/docs/
  - .pipeline/tasks/

requires:
  skills: []
  packages: []
  credentials: []
  system: []

handoff_to: []
---

## Skill Contract

### What this skill does
This skill interacts with the user to define the topic, goals, data sources, and methodologies of a hydrology research project, ultimately generating the structured research brief and task JSON files for the pipeline.

### What you need before running this skill
1. User input regarding their hydrology research project goals and data sources.
2. (Optional) Existing pipeline files in the .pipeline/ directory.

### What this skill produces
- .pipeline/config.json (JSON format)
- .pipeline/docs/research_brief.json (JSON format)
- .pipeline/tasks/tasks.json (JSON format)

### Directory structure created
```
.pipeline/
  docs/
  tasks/
```

### Passing output to the next skill
The pipeline files are read by the system to orchestrate subsequent pipeline tasks.

# Hydro Pipeline Planner

Run an interactive planning flow that turns user conversation into:
- `.pipeline/docs/research_brief.json`
- `.pipeline/tasks/tasks.json`

Keep this file short. Load full schemas and field-level rules from:
- `references/pipeline-contract.md` (index)

Read only what you need:
- `references/generation-rules.md`: generation logic, ordering, dependencies, `nextActionPrompt`
- `references/brief-schema.md`: `.pipeline/docs/research_brief.json` contract
- `references/tasks-schema.md`: `.pipeline/tasks/tasks.json` contract

## Non-negotiables

- Work only inside the current project directory.
- Do not fabricate data sources, models, or hydrological variables.
- Ask follow-up questions when information is vague; do not guess.
- Ask in small batches (2-3 questions), not a long static form.

## Workflow

## 1) Inspect existing pipeline state

Check:
- `.pipeline/docs/research_brief.json`
- `.pipeline/tasks/tasks.json`
- Content in `Data/`, `Models/`, `Analysis/`, and `Publication/` directories.

If brief exists, summarize title, goal, current `startStage`, and completion status, then ask:
- Refine existing brief/tasks
- Regenerate from scratch
- Change the starting stage

## 2) Collect project context via conversation

Capture at least:
- Hydrological Topic/Problem (e.g. streamflow forecasting, flood routing)
- Goal or hypothesis
- Data sources (e.g. USGS NWIS, NOAA GHCN, ERA5)
- Modeling Approach (e.g. SWAT, LSTM, PIML)
- Evaluation Metrics (e.g. NSE, KGE, RMSE)

**Resolve data location early** — ask once, store in workflow state so all downstream skills inherit it:
1. Check if `Data/raw/` exists inside the project workspace. If yes: "I found a `Data/raw/` folder in this project — I'll use that as the data directory."
2. If `HYDRO_DATA_DIR` is set: "I see `HYDRO_DATA_DIR` is configured — data will be read from there."
3. Otherwise ask: *"Do you have existing data locally, or should I download it? If locally, where is it? (You can also just drop data into `Data/raw/` inside this project and I'll find it automatically.)"*

Store the resolved path as `decisions.data_dir` in workflow state via `PATCH /api/projects/workflow`. All fetch skills will read this decision rather than asking again.

**Determine the starting stage** early in the conversation. Use these customized hydrological stages instead of the generic ones:
- If the user needs to download or clean raw spatial/timeseries data → `startStage = "data_acquisition"`
- If the user has data but needs to build or train models → `startStage = "modeling"`
- If the user has model outputs and needs hydrograph analysis or validation → `startStage = "analysis"`
- If the user has final results and needs a paper/report → `startStage = "publication"`
- If starting from scratch → `startStage = "data_acquisition"` (default)


## 3) Write pipeline files

Create if missing:
- `.pipeline/config.json`
- `.pipeline/docs/research_brief.json`
- `.pipeline/tasks/tasks.json`

Use the exact JSON contracts and generation rules in:
- `references/pipeline-contract.md` and linked reference files

Rules:
- Set `pipeline.startStage` to the determined starting stage.
- **Generate tasks only for stages >= `startStage`** in the stage order: data_acquisition < modeling < analysis < publication.
- Tailor blueprint titles/descriptions to the hydrological topic (e.g., "Delineate Catchments", "Train PIML Model", "Calculate NSE").
- Resolve recommended skills from local available skills (`skills/`).

## 4) Summarize and confirm next action

After writing files, present:
- Brief summary (title, goal, starting stage, filled vs missing sections)
- Task overview (count by stage + first 2-3 task titles per stage)
- Recommended first task and why

## 5) Handle iteration requests

If user asks for updates:
- Update brief content directly when only text/content changes.
- Regenerate `tasks.json` when pipeline structure/blueprints/stages change.
- If user asks to change the starting stage: update `pipeline.startStage` in the brief, then regenerate `tasks.json`.
