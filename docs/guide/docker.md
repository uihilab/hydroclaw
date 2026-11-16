# Containers

HydroClaw uses containers in two ways. Some models are published by their developers as container images and run that way when no package installs them on your machine. HydroClaw itself can also run in a container, with Docker Compose, instead of being installed with Node.js and Python.

## Models that run in containers

A few methods in the method graph have a container implementation: a model its developers publish as an image, for models that no package installs on this machine.

| Method | Model | Image (publisher) | Size |
|---|---|---|---|
| Snowmelt (`snow.snow17`) | SNOW-17 in the NextGen framework | `awiciroh/ciroh-ngen-image` (CIROH / Alabama Water Institute) | 4.7 GB |
| Glacier mass balance (`glacier_mb.oggm`) | OGGM | `ghcr.io/oggm/oggm` (OGGM) | 0.8 GB download |
| Glacier runoff (`glacier_runoff.oggm`) | OGGM | `ghcr.io/oggm/oggm` (OGGM) | 0.8 GB download |
| Glacier mass balance and runoff (`glacier_mb.pygem`, `glacier_runoff.pygem`) | PyGEM | `ghcr.io/pygem-community/pygem` (PyGEM-Community) | 6.2 GB |

The Methods page lists them under each capability, and **Runnable methods** shows which have a tested adapter. Every image is pinned to its digest, so a study always runs the same model build.

### Running a model workflow, step by step

1. **Check the engine.** Settings → **Environment** → **Containers** shows the engine HydroClaw found (Docker Desktop, Podman, or Apptainer) and the model images already on the machine. With none, the section shows how to install one. **Fetch now** downloads an image ahead of the first run.
2. **Pick a workflow.** On the Studies page, **From a workflow** → **Models**:

    | Workflow | What it does | Image |
    |---|---|---|
    | NWM streamflow evaluation | National Water Model v3.0 retrospective against USGS gauges: seasonal skill with confidence intervals, flow-duration curves, peaks, low flows | none (data only) |
    | NWM flood forecast | Operational NWM forecasts at gauges against NWS flood categories and observed flow | none (data only) |
    | NextGen basin simulation | NextGen In A Box for a gauge's basin: hydrofabric, AORC forcing, CFE and NOAH-OWP-Modular (SNOW-17 where snow matters), t-route, evaluation against USGS and NWM | NextGen (CIROH), 4.7 GB |
    | SNOW-17 calibration | SNOW-17 at SNOTEL stations: calibration (DDS or SCE-UA), held-out years, parameter sensitivity | NextGen (CIROH), 4.7 GB |
    | Glacier projections (OGGM) | The basin's glaciers (found from RGI automatically) under CMIP6 scenarios to 2100: volume, area, runoff, peak water | OGGM, 0.8 GB download |
    | Glacier projections (PyGEM) | PyGEM with Bayesian calibration for the same questions | PyGEM, about 16 GB |

3. **Set the scope** on the map: the gauge or stations and the period. A glacier workflow finds the basin's glaciers itself; giving `rgi_ids` in the scope uses those instead.
4. **Read the plan.** Steps that run in an image are tagged **Container**, and the plan says which image, whether it is on this machine, and how large the first download is. Steps the graph has no tested script for yet show **needs a script**: the agent writes and checks one before the run.
5. **Run.** The first run of a model step downloads its image; later runs use the local copy. Each run records the image digest, so the study can be rerun with the same model build. To run the heavy steps on a cluster, place them on a node (Settings → **Compute**) with Apptainer; see the next sections.

### How a container step runs

- **Only when chosen.** A container option always ranks below an installable package for the same method. Its image is pulled the first time a step that uses it runs, never before. The plan shows whether the image is already on the machine and how large the download is.
- **Only the step folder.** The step's own folder is the only mount, at `/work`. The container cannot see the rest of the study, your home folder, or HydroClaw.
- **Network off.** The container has no network unless the model downloads its own reference data. OGGM is one such model: it fetches its preprocessed glacier directories when it runs. Each method's adapter states whether it needs the network.
- **Recorded.** The run record holds the engine, the image and its digest, the command, whether the network was on, the run time, and the exit code. `container.log` in the step folder keeps the model's output.

### Engines

HydroClaw uses the first container engine that works:

1. **Docker**, when its engine answers. This is Docker Desktop on Windows and macOS, or Docker Engine on Linux.
2. **Podman**, the daemonless alternative to Docker.
3. **Apptainer** or **Singularity**, the engines HPC clusters provide. They convert an image once to a `.sif` file in `~/.hydroclaw/images` (set `HYDROCLAW_IMAGE_DIR` to put it elsewhere, such as a project or scratch folder) and run it from there. Unprivileged Apptainer cannot always turn the network off. HydroClaw tests this before the step runs and records the outcome; when isolation is not possible, the container shares the host's network.

Set `HYDROCLAW_CONTAINER_ENGINE` to `docker`, `podman`, `apptainer`, or `singularity` to choose one. Set `HYDROCLAW_CONTAINER_GPU=1` to pass the GPUs through to the container (`--gpus all` for Docker, `--nv` for Apptainer).

Settings → **Environment** → **Containers** shows the engine found on this machine and how many images it holds.

### On a compute node

A container step can run on a compute node like any Python step: the node needs a container engine, and the node's switch **Steps may run code an agent wrote or registered** must be on, because the model's adapter runs through the Python runner. **Test connection** (Settings → **Compute**) lists the engines the node has. On a Slurm cluster, the step runs as a batch job and uses Apptainer or Singularity, which most clusters provide; Docker is rarely available there.

- **Images in the work folder.** Images are converted once and kept in `.hydroclaw/images` inside the node's work folder, which can be project or scratch space, rather than in a home folder with a small quota.
- **Fetched before the job.** On a Slurm cluster, HydroClaw fetches and converts the image on the login node before it submits the job, because compute nodes often have no internet access. The job then runs the converted image.
- **Modules.** Many clusters provide Apptainer as an environment module. List the modules in the node's **Modules to load** (Settings → **Compute**, for example `apptainer/1.3.4`); HydroClaw loads them before each step, and before fetching an image, with `module load`.
- **Engine.** **Container engine** picks one engine on that node; left empty, HydroClaw uses the first one it finds.
- **GPUs.** A step whose Slurm request asks for GPUs passes them to the container (`--nv`).

See [Compute nodes](compute.md).

## Running HydroClaw in a container

The repository includes a `Dockerfile` and a `docker-compose.yml`. The image holds the server, the built web app, and the private Python environment for methods. R is added with a build argument.

1. Install Docker (Docker Desktop on Windows and macOS).
2. In the repository folder, copy `.env.example` to `.env` if you want to change any setting.
3. Choose where your studies live. By default they go to `HydroClaw-studies/` in the repository folder; set `HYDROCLAW_STUDIES` in `.env` to use another folder. On Linux, create the folder first so that it belongs to you.
4. Start HydroClaw:

    ```bash
    docker compose up -d --build
    ```

5. Open <http://localhost:3100> and sign in to an agent provider in Settings → **Agent**. The image includes the Claude agent SDK; the Codex CLI is not installed in it.

To add R, set `HYDROCLAW_WITH_R=true` in `.env` before building.

### What is kept

| Data | Where |
|---|---|
| Studies | `HYDROCLAW_STUDIES` on your machine (default `./HydroClaw-studies`), so you can open their files directly |
| Settings, agent sign-ins, the user library (`~/.hydroclaw`, `~/.claude`, `~/.codex`) | the `hydroclaw-home` volume |
| Python and R packages that methods install | the `hydroclaw-venv` and `hydroclaw-rlib` volumes |

Rebuilding the image keeps all three. `docker compose down -v` deletes the volumes along with your settings and sign-ins.

### Models in containers when HydroClaw runs in a container

HydroClaw in its container starts model containers through your machine's Docker engine. Add the second compose file and give the absolute path of your studies folder:

```bash
HYDROCLAW_STUDIES=/home/you/HydroClaw docker compose -f docker-compose.yml -f docker-compose.containers.yml up -d --build
```

The engine mounts paths as your machine sees them, and `HYDROCLAW_MOUNT_MAP` (set by the compose file) translates the study folder from the container's path to yours. On Linux, set `DOCKER_GID` to the group of `/var/run/docker.sock` (`stat -c %g /var/run/docker.sock`).

Access to the Docker socket is access to your machine's Docker engine, which can start any container with any mount. Use this only on a machine you control.

### Security

The compose file publishes HydroClaw on `127.0.0.1` only, as HydroClaw binds when installed directly. Inside the container it listens on all of the container's addresses, which is how a published port reaches it. Before publishing it on another address, read [Security](security.md): sign-in, TLS, and `HYDROCLAW_ALLOWED_HOSTS`.
