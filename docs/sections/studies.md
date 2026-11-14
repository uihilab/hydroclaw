# Studies: what they are and how to explore them

**Studies** is the home page of HydroClaw. It shows every study on a map and in a table, and it is where you start a new one. Selecting the HydroClaw wordmark in the header always brings you back here.

## What a study is

A study is the work behind one paper: its research questions, the places it covers, and their periods. Each study is a folder under the studies folder (`~/HydroClaw` by default) that holds the data, the plans, the run records, the figures, and the manuscript. The page and the agent both read that folder, so they always describe the same state. A study moves through five stages: **Scope**, **Data**, **Analysis**, **Results**, and **Manuscript**. [Studies](../guide/studies.md) in the Guide describes each stage.

## The page

- **Start a study.** A panel with **New study** and **From a workflow**. On wide screens it also lists how a study runs (Scope, Data, Analysis, Results, Manuscript). On a narrow screen the panel comes first.
- **Where your studies are.** A map with one dot per study, placed at the site set in its Scope stage. The note above the map says how many studies have no site yet. Each dot carries the study's name, and selecting it opens the study. Drag the map's bottom edge to resize it, and double-click the edge to reset it.
- **The table.** One row per study, with these columns:

| Column | What it shows |
|---|---|
| Study | The study's name |
| Place | The study area's name and size in km², or *not set* |
| Analysis | The title of the plan, or *none yet* |
| Stage | A five-segment bar for Scope, Data, Analysis, Results, and Manuscript, with the next step under it (*Next: …*) |
| (actions) | **Rename** and **Delete**; on wide screens they appear when you point at the row |

- **Examples.** Rows marked *Example* are the worked studies shipped with HydroClaw (`examples/`). **Open** copies one into your studies folder, so you can rerun it or explore it without changing the original.
- With no studies yet, the table reads "No studies yet. Start one with New study."

## How to explore your studies

1. **Find a study.** Use the map to see where your work is, or scan the table: **Stage** shows how far each study has gone and what comes next.
2. **Open it.** Select its row or its dot on the map. The **Study** page opens with the agent docked on the right.
3. **Move around inside it.** The bar under the header shows *Studies / study name* and the study's pages:
    - **Study**: the questions and the five stages, with the **Next** bar naming the next action.
    - **Data sources**: the datasets that cover the scope, and the files you registered.
    - **Workbench**: **Files** (the study folder), **Shell** (a terminal in the study folder), **Versions** (the study's version history), and **Compute** (the SSH machines and Slurm clusters registered in Settings).
4. **Go back.** Select **Studies** in the study bar or in the header.

## Start, rename, or remove a study

- **New study** opens a short wizard (**Type → Configure → Confirm**). Choose **New Workspace** to create a folder, or **Existing Workspace** to add a folder you already have, then give the study a name and a path. When you add an existing folder, the agent is asked to scan it.
- **From a workflow** lists ready-made research workflows by category. Each card names its datasets and outputs, and **Launch** creates a study from it. **Build Your Own** takes a title, a research goal, and optionally datasets and desired outputs.
- **Rename** a study from its row on this page, or select its name in the study bar. Press Enter to save or Escape to cancel. Renaming changes the name HydroClaw shows; the folder stays where it is. An empty name goes back to the folder's name.
- **Delete** asks for confirmation. A study inside the studies folder is moved to its `.deleted` folder, where you can restore it. A study added from elsewhere is only removed from the list, and its folder is kept.

## Good to know

- A dot appears on the map only once the study's scope has a site or region.
- The map tiles come from OpenFreeMap and need a network connection; the table works offline.
- To change where new studies are created, open Settings → **Studies** → **Studies folder**.
