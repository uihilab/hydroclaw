# Getting started

This page takes you from a fresh clone to a first conversation with the agent in a study.

## Ways to run HydroClaw

| Way | When to choose it | Start |
|---|---|---|
| **Installed** with Node.js and Python | Your own computer, with agents installed on it; the rest of this page | `npm install`, then `npm run dev` |
| **In Docker** with Docker Compose | No Node.js or Python to install, or a server you share; studies stay in a folder on your machine | `docker compose up -d --build`, then <http://localhost:3100> ([Containers](docker.md#running-hydroclaw-in-a-container)) |
| **With a cluster** for the heavy steps | HydroClaw runs here; steps run on an SSH machine or a Slurm cluster, including model images through Apptainer | Settings → **Compute** ([Compute nodes](compute.md)) |

Methods that their developers publish as container images (SNOW-17 in NextGen, OGGM, PyGEM) run through Docker or Podman on your computer, or Apptainer or Singularity on a cluster, in any of the three ways. Settings → **Environment** → **Containers** shows the engine found and the images present.

## Requirements

- Node.js 20, 22, or 24 (`package.json` engines). Node 22 LTS is the safest choice; Node 25 fails to build `better-sqlite3`.
- Python 3.10 or later, on `PATH` as `python` (Windows) or `python3` (macOS, Linux).
- Optional: R (for R methods), Quarto and TeX (to render the manuscript), and Docker or another container engine (for models published as images; see [Containers](docker.md)).
- At least one agent provider: Claude Code, Codex, or Antigravity CLI (`agy`, for Gemini models), a local model server, or an API key (see [Agents](agents.md)).

### On a computer with nothing installed

HydroClaw needs Git, Node.js 22 LTS, and Python 3.10 or later; R, Quarto, and a container engine can be added later.

**Windows** (PowerShell):

```powershell
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
winget install --id Python.Python.3.12 -e
```

Close and reopen PowerShell, then check that `node -v`, `git --version`, and `python --version` print versions. If `python` opens the Microsoft Store instead, turn off the `python.exe` and `python3.exe` entries under Settings → Apps → Advanced app settings → App execution aliases.

**macOS** (Terminal): the Xcode Command Line Tools provide Git and a compiler, Homebrew provides Python (the `python3` of the Command Line Tools is 3.9, too old), and nvm provides Node.js 22:

```bash
xcode-select --install
brew install python
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
```

Open a new terminal, then:

```bash
nvm install 22
```

**Linux** (Debian or Ubuntu):

```bash
sudo apt update && sudo apt install -y git python3 python3-venv build-essential curl
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
```

Open a new terminal, then:

```bash
nvm install 22
```

Then follow the install steps below, and install and sign in to one agent provider ([Agents](agents.md)). With only Docker installed, HydroClaw also runs in a container ([Containers](docker.md#running-hydroclaw-in-a-container)).

Newer npm releases (11.16 and later) skip dependency install scripts that a project does not approve, and npm 12 refuses dependencies fetched from a URL. HydroClaw's `package.json` approves the install scripts it needs and its `.npmrc` allows its one URL dependency, so `npm install` needs no extra flags.

## Install

```bash
git clone https://github.com/uihilab/hydroclaw.git
cd hydroclaw
npm install
cp .env.example .env
```

`npm install` also runs a post-install step that makes `node-pty`'s helper executable on macOS, for the Shell tab.

### If npm install fails

`npm install` must finish without errors; `npm run dev` checks that the dependencies are present and that the SQLite module loads before it starts anything. Four dependencies are compiled modules (`better-sqlite3`, `sqlite3`, `bcrypt`, and `node-pty`), and `esbuild` checks its platform binary when installed; each needs its install script to run. npm 11.16 and later run a dependency's install scripts only when the project's `allowScripts` approves them; HydroClaw's `package.json` approves these five, so `npm install` builds them. npm 12 also refuses dependencies fetched from a URL unless allowed; the project's `.npmrc` sets `allow-remote=root`, which allows only the URLs in HydroClaw's `package.json` (SciWrid-Toolkit, not published on the npm registry). A copy installed before that approval was added has unbuilt modules and prints "install scripts blocked"; `npm rebuild better-sqlite3 sqlite3 bcrypt node-pty esbuild` builds them in place. npm downloads prebuilt binaries for the compiled modules and compiles them only when no binary can be downloaded, for example behind a proxy or firewall that blocks GitHub release downloads, or on a Node version without binaries (Node 25). Compiling needs a C++ toolchain: Visual Studio Build Tools with "Desktop development with C++" on Windows, the Xcode Command Line Tools on macOS, or `build-essential` and `python3` on Linux. After switching Node versions, the same `npm rebuild` command rebuilds them; deleting `node_modules` and running `npm install` again also works.

## Set up the compute environments

HydroClaw runs methods in private environments inside the install folder and never touches your global Python or R.

- **Python.** `node scripts/setup-python-env.js` creates `compute/.venv` and installs `compute/requirements.txt`. If you skip it, HydroClaw creates the environment the first time a Python method runs, which makes that first run slow.
- **R.** Install R from CRAN first. `node scripts/setup-r-env.js` creates `compute/.Rlib` and installs `jsonlite`. Pass package names to install more (`node scripts/setup-r-env.js lmomco trend`). Packages a method declares are installed from CRAN on first use. HydroClaw finds `Rscript` through `RSCRIPT_BIN`, then `PATH`, then the standard install folders.

Settings → **Environment** shows what this machine can run (Python, R, Node, Docker, Quarto, Pandoc, TeX) and which data credentials exist. Select **Check again** after you install something.

## Run HydroClaw

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server and the Vite dev server together. The server takes `PORT` and Vite takes `VITE_PORT` from `.env` (3100 and 5200 by default), or the next free port above each; values set in the shell win over `.env`. Open the Vite URL that the console prints. |
| `npm start` | Builds the app into `dist/`, then starts the server, which serves the app and the API on one port (`PORT` in `.env`, 3100 by default). |
| `npm run build` | Rebuilds `dist/` only. |
| `npm run server` | Starts the server alone, restarting it when server files change. |
| `npm run typecheck` | Type-checks the frontend. |

When `dist/` exists, the server serves it. If you change files in `src/` and use the server's port, run `npm run build` to see the change.

HydroClaw has no sign-in page when you open it on the same machine: a request from `localhost` gets a session for the local user. Before you expose HydroClaw beyond localhost, set `JWT_SECRET` in `.env`.

## Sign in to an agent provider

1. Open **Settings** (top right), then **Agent**.
2. Pick a provider in the list. Each one shows its status, for example `signed in`, `not installed`, or `not signed in`.
3. For Claude Code, Codex, or Antigravity, select **Login**. For Antigravity, run `agy` once in a terminal to sign in instead. HydroClaw opens a terminal that runs the CLI's own login (for example `codex login`). The CLI must be installed first.
4. For Ollama or LM Studio, start the local server; HydroClaw lists the models it serves.
5. For Groq, Together AI, Mistral, or Fireworks, set the API key variable in `.env` (for example `GROQ_API_KEY`) and restart the server.

## Create a first study

1. Go to **Studies** and select **New study**. The **Create New Project** dialog opens.
2. Choose **New Workspace** (or **Existing Workspace** to add a folder you already have), then select **Next**.
3. Enter a **Project Name**. The **Workspace Path** is filled in under the studies folder; change it if you want.
4. Select **Next**, review the settings, and select **Create Project**.

HydroClaw prepares the folder: stage folders such as `Data/`, `Analysis/`, and `Reporting/paper/`, the agent instructions (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), links to the agent procedures, and the `hydroclaw` MCP server for the agent CLIs.

To change where new studies are created, open Settings → **Studies** → **Studies folder**.

## The first conversation

1. Open the study. The **Study** page opens on the Scope stage, and the agent is docked on the right. If it is hidden, select **Agent** on the right edge.
2. In the agent panel, choose a provider and a model (**Choose Your AI Assistant**, **Select Model**).
3. Either type your question, or select **Ask the agent** in the **Next** bar. That button puts a prepared request in the message box; nothing is sent until you press send.
4. A good first message states the question, the place, and the period, for example: "Flood frequency at USGS gage 01646500 for 1930–2023. Is the annual peak series stationary?"

The agent calls `get_study` first, asks once for anything missing from the scope, and records it. From there, follow [Studies](studies.md).
