# Studies

The **Study** page takes one study from scope to manuscript. Everything on it is read from the study folder (`workflow_brief.json`, `.hydroclaw/questions.json` and each question's plan, the run records, `Reporting/paper/`), so the page and the agent always describe the same study. Buttons on the page either act directly (save the scope, build or run the plan, assemble the manuscript) or put a precise request in the agent's message box for you to send.

## Questions

A study is the work behind one paper, and a paper usually asks more than one question. Each question has its own plan, runs, and results; all of them feed the one manuscript.

- **Add question** (top right) asks for the question and, when the scope has several places (domains or gauges), the places it uses. With none chosen, it uses all of the study's places.
- With two or more questions, the header lists them (Q1, Q2, …) with what each uses, where its plan and run stand, and the agent tokens spent on it. Select one to show it in Data, Analysis, and Results. Scope and Manuscript belong to the whole study.
- Selecting a question also makes it the one the agent works on by default. The agent can add or change questions with `set_question` and passes `question` to `plan_study` and `run_plan`.
- A later question can use an earlier one's results: a plan step parameter `{questions.q1.steps.<step>.<field>}` takes that field from Q1's latest run. Until Q1 has run, the plan says it waits for Q1; rebuild it once Q1's results are in.
- Figures and analysis tables of Q2 and later go to `Figures/q2/` and `Analysis/outputs/q2/`, so two questions using the same tool do not overwrite each other.
- Studies from before questions open with their plan as Q1.

## The page header

- **Title, place, and period.** The recipe or plan title, the question (with several questions, the study title and the question list), the study area, the period, and the drainage area when known. **Refresh** re-reads the folder.
- **Next.** The next action and, when one applies, a button for it (**Build plan**, **Run plan**, or **Assemble manuscript**) and **Ask the agent**.
- **Token bar.** "Agent tokens used on this study: N of M", split by stage. It turns amber above 70% and red above 90% of the budget (see [Tips](tips.md#token-budget)).
- **Stage rail.** Scope, Data, Analysis, Results, Manuscript, each with a status mark. Select a stage to open it.

## 1. Scope

1. Choose **Point** or **Region**.
2. For a point, enter **Latitude** and **Longitude** or click the map. For a region, click one corner on the map and then the opposite corner (Esc cancels; dragging still pans the map), or enter north, south, west, and east.
3. Set **Start** and **End**.
4. Select **Save** to keep a draft, or **Confirm scope** to confirm it. Once confirmed, the button reads **Update and keep confirmed**.

The agent records richer scopes with `set_scope`: stations of any network (stream gages, tide gauges, wells, buoys, found with `find_sites`), several domains, datasets and their roles, variables, and strata (season, decade, water year). Each question then names the places it uses. A study scoped to a single gage earlier shows as its point.

## 2. Data

- **Registered datasets** lists data you registered (see [Data](data.md)); it is used in place and never copied.
- **Data retrieval** lists the plan's fetch steps, with a coverage note when the fetcher can check availability before downloading. With no fetch steps, the page says the plan uses only data already in the project.

## 3. Analysis

1. Open **Choose an analysis…**. **Ready-made analyses** are recipes: 23 built-in ones, covering 24 of the 33 workflows on the workflow page, plus any you saved. A study started from one of those workflows needs no choice: confirming the scope builds its plan. Steps that use an established package rather than a built-in skill wait for a short script the agent writes; **Next** asks for it. The **Method graph: …** groups list every capability by domain. For the 9 workflows without a recipe (MODFLOW setup, soil-moisture deficit, seasonal ESP outlook, SAR flood mapping, wind and orographic precipitation, reservoir operations, irrigation demand, paper drafting and analysis replication), the agent composes the plan from the method graph, or does the work with its own skills.
2. For a method-graph capability, type the variables in the box next to it (for example `discharge`). General methods such as trend tests need them.
3. Select **Build plan** (later **Rebuild plan**). The plan is for the selected question; when the scope has several places, the chips above the plan choose the ones this question uses.

The plan has a status. **ready** means it can run; otherwise the page lists what is missing ("Needs from the scope: …") or which steps are blocked. **Run plan** is enabled only when the plan is ready.

Each step card shows the tool chosen, its runtime, and badges: **Validated**, **Induced, not yet validated**, **Established package**, or **Installs on first use**. **Why this tool** lists the reasons and the alternatives; **Use this** rebuilds the plan with that alternative. A package alternative is marked **Package · agent writes script**: such a step waits for a short script, and **Ask the agent to write the script** requests it. Steps fanned out over datasets or domains appear as one card with a status per instance.

Other panels on this stage:

- **Missing capabilities.** Steps with no tool. **Ask the agent to induce it** starts the induction route in [Agents](agents.md#inducing-a-missing-method).
- **How this plan connects.** The plan as a graph: datasets, method steps, assumption checks (dashed), figures, and missing steps. Hover a box for the method and package.
- **Skills grown for this study.** Skills induced here, with their source and validation result.
- **Decisions.** Choices the agent recorded with `record_decision`, with reasons. The manuscript uses them.

## Running the plan

**Run plan** runs every step as one pipeline: up to four steps at a time, with a 60-minute wall-clock limit. While it runs, the page updates every three seconds, including runs the agent started from chat. The button then reads **Run again**.

Completed steps are cached. A step whose skill version, entry point, parameters, and input files are unchanged, and whose outputs still exist, reuses its earlier result instead of running again. The agent can force a full re-run with `run_plan` and `fresh: true`.

### When a step fails

- The step card turns red and shows the error.
- Every step downstream of the failed step is skipped, not only its direct dependents. Steps that do not depend on it still run.
- The **Next** bar names the failed steps. **Ask the agent** (or **Ask the agent to fix** on the card) asks the agent to diagnose the cause, fix it, and re-run.
- On the re-run, the steps that already completed come from the cache, so only the failed and skipped steps compute.

The project instructions tell the agent to fix the cause and re-plan, not to retry blindly.

## 4. Results

- One panel per analysis step with its key numbers (for example the 100-year flood with its confidence limits, or the trend and Sen slope), the skill that produced them, and the run record path.
- **Figures** from `Figures/` and `Analysis/outputs/`. Select a figure to open it.
- **Quality checks**, "N of M met": the checks each step declares (record length, gap fraction, distribution fit, and similar). Assumption checks, such as a trend test for stationarity, run as their own plan steps.

## 5. Manuscript

**Progress** tracks three steps: **Assembled from the run records**, **Narrative sections written**, and **Reviewed against the evidence**.

1. **Assemble.** The button is enabled once a run has succeeded. HydroClaw writes the facts sheet (`Reporting/paper/facts.md`), which holds the places, datasets with their citations, methods with their references, decisions, software, results, figures, and a word target for each section. It also lays out `Reporting/paper/manuscript.qmd`. The default length is about 10,000 words of main text; the agent can assemble with another `target_words`, such as a journal's limit.
2. **Draft Study area and data, Methods, and Results.** Select a section and **Ask the agent** to draft it. The agent reads only that section's facts, writes it under the paper-writing rules, saves it, and stops. The section list shows each section's words against its target and flags numbers that no run record explains. Read the section, edit it in place or leave notes, then **Approve** it.
3. **Write your sections.** The abstract, introduction, discussion, and conclusions are yours. The agent drafts them only when you ask.
4. **Review.** Ask the agent to run the paper reviewer. It writes `Reporting/paper/review_result.json`, with each issue rated critical, major, or minor. Address the issues and review again.

**Re-assemble** after any new run. Slot text survives re-assembly. The **Files** panel links every file in `Reporting/paper/`.

### Citations and references

Citations and references follow APA Style (7th edition). Sections cite works by key (`[@Key]`), and the key becomes "(Author, Year)" in the paper. The reference list holds only the works the paper cites. Datasets are cited as data sets, with their provider and the date they were retrieved. Software is cited with its version: the runtimes, every package the analysis used, and HydroClaw. The Data availability and Software and code availability statements are written from the records with those citations. With Quarto installed, the paper is rendered through the bundled APA 7 style (`apa.csl`) to `.docx` and `.pdf`. Without Quarto, HydroClaw writes the APA 7 citations and reference list into `.docx` and `.tex` itself.

Works cited in a section must be verified first: the DOI resolves, the record matches, and the work supports the sentence. A method developed in the study needs no citation and is described in full in Methods.

### Several questions

With several questions, the Study area table lists the questions that use each place. Methods describes each method once and notes which questions used it. Results has one subsection per question, drawn from that question's latest finished run, and figures are numbered across questions. There is one Discussion for the whole paper.

## The task pill

The pill sits above the agent's message box. It shows "done/total done · pending pending", the title of the next task, and **Use in Chat**, which puts that task's request in the message box. Expand it for a progress bar, counts of Done, In Progress, and Pending, and **All Tasks**.

The tasks come from the plan: one per plan step, plus three manuscript tasks (assemble, write the narrative, review). A failed step appears as a task to review, and a skipped step as deferred. The list is re-read when an agent turn ends. It is stored in `.pipeline/tasks/tasks.json` and rebuilt from the plan, so do not edit it.
