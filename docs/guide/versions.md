# Version history and GitHub

Each study can keep a version history: a record of how its scope, plans, scripts, run records, results, and manuscript changed over time. The history lives in the study's own folder, on your computer, and works without GitHub. Publishing to GitHub is optional; it gives the study a backup, a place to share it, and a fixed snapshot to cite.

HydroClaw does this with Git alone. Signing in to GitHub goes through Git Credential Manager, which ships with Git for Windows; nothing else needs installing.

## Start the history

Open a study, go to **Workbench** → **Versions**, and select **Start version history**. HydroClaw makes the study folder a Git repository, writes a `.gitignore` for it, and makes the first commit.

Commits are signed with the name and email in Settings → **Versions** → **Name and email on your commits**. Set them first if they are empty; once GitHub is connected, one button fills them with your GitHub name and GitHub's private no-reply address.

## What the history keeps

| Kept | Left out |
|---|---|
| Scope and questions (`workflow_brief.json`, `.hydroclaw/questions.json`) | Downloaded data files in `Data/` |
| Each question's plan (`.hydroclaw/questions/`) | Caches and staging folders |
| Scripts the plans ran (`.hydroclaw/scripts/`) | Files over 50 MB (listed in `.gitignore` and shown in the tab) |
| Run records and pipelines (`.hydroclaw/runs/`, `.hydroclaw/pipelines/`) | Study settings (`.hydroclaw/settings.json`) |
| Results, tables and figures (`Analysis/`) | |
| Each dataset's request record (`Data/*/dataset.json`) | |
| The manuscript (`Reporting/`) | |

Downloaded data stay out because they can be gigabytes and can be fetched again: each `dataset.json` keeps the request and the checksums of the files retrieved, so whoever opens the study reruns its plans and HydroClaw retrieves the same data.

## Commit

The **Versions** tab lists what changed since the last commit, grouped as **Scope**, **Plans**, **Scripts**, **Run records**, **Results**, **Manuscript**, **Data requests**, and **Other**. Select the groups or files to include, write a short message (or use the suggested one), and commit. HydroClaw never commits on its own. The **History** view shows each commit and what it changed: a plan parameter, a number in a table, a figure.

## Connect GitHub

Settings → **Versions** → **GitHub** → **Connect GitHub** asks Git Credential Manager for your GitHub sign-in. The first time, it opens GitHub in your browser; after that it answers on its own. HydroClaw uses the sign-in only in memory to read your account and repositories, and never stores it. Settings then shows **Connected to GitHub as @your-account**, with a link to your profile.

Git Credential Manager comes with Git for Windows. On macOS and Linux it is a separate install ([git-credential-manager](https://github.com/git-ecosystem/git-credential-manager)); without it, Git asks for a GitHub sign-in or token on the first push.

## Publish a study

With history started and GitHub connected, the **Versions** tab of a study that has no remote shows **Publish to GitHub**:

- **Create a new repository**: choose the owner (your account or one of your organizations), the name (the study's name by default), and **Private** (default) or **Public**, then **Create repository and push**.
- **Connect a repository you already have**: pick it from your repositories, searchable and newest first, or paste its address, then **Connect**.

Either way, the repository's page opens on GitHub. From then on, the top of the **Versions** tab links to **Open on GitHub** and **Commits**, and **Push** and **Pull** keep the two copies in step, for example with a co-author working on the same study.

## Open a study from GitHub

A study published this way opens on another computer like any repository: clone it into the studies folder, or add the clone in HydroClaw with **Existing Workspace** on the Studies page. Running its plans fetches the data again from each `dataset.json`.

## Cite a study

To cite the exact state behind a paper, make a release of the repository on GitHub. Linking the repository to [Zenodo](https://docs.github.com/en/repositories/archiving-a-github-repository/referencing-and-citing-content) gives each release a DOI.
