# Compute nodes

A plan can run some of its steps on another machine: an SSH server or a Slurm cluster. Nodes are registered in Settings → **Compute** and shared by every study. Inside a study, **Workbench** → **Compute** uses them: a terminal, Sync, a command box, and, for Slurm, the partition list, the job queue, and job submission. When no node is registered yet, the Workbench tab offers **Add Node**, and the node is saved to Settings.

Read [Security](security.md) before registering a node: it states what HydroClaw protects on the node, what it does not, and which clusters cannot be used.

## Registering a node

1. In Settings → **Compute**, select **Add Node**. **Test connection** checks a node after it is saved.
2. **Type.** **Slurm HPC** for a cluster, so that each step runs as a batch job. **Direct GPU** only for a machine of your own; on a cluster, a Direct node would run analyses on the login node.
3. **Host**, **Port**, **Username**, and **Work Directory**. The work directory should be on the cluster's shared file system (project or scratch space), because HydroClaw builds the node's Python environment from the login node and the jobs run on compute nodes.
4. **Authentication.** HydroClaw stores no password and no private key.
   - **SSH agent** (recommended): load a passphrase-protected key with `ssh-add`. On Windows, enable the OpenSSH Authentication Agent service first.
   - **Key file**: the path of a key file you keep. HydroClaw stores the path only.
   - **Terminal only**: ssh asks for the password in the terminal; plans and Sync cannot use the node.
5. **Slurm defaults** (Slurm nodes): partition, account, time limit, and GPUs. A step can override them.
6. **Agent switches**, both off by default:
   - **Agents may place plan steps on this node.** When off, steps run on the node only from a plan you start yourself.
   - **Steps may run code an agent wrote or registered.** Runner scripts (the short package scripts an agent writes for a step) and induced skills. Most recipe steps that call an established package run through a runner script, so this switch is needed for them.
7. Before the first plan, connect once from a terminal of your own (`ssh user@host`) and compare the host key fingerprint with the one your computing center publishes. HydroClaw pins the key on its first connection and stops if it ever changes.

**Test connection** reports the system, GPUs, Slurm version, and container engines (Docker, Podman, Apptainer, or Singularity) of the node.

## Running steps on a node

Steps are placed on a node when a plan is run with a placement: all steps, the steps of one capability, or single steps; the others run on this computer. An agent places steps with `run_plan` (`node`, `placement`, and `node_options` for Slurm settings), and only on a node whose switches allow it. The agent sees each node's type, Slurm defaults, and switches through `list_compute_nodes`.

For each step placed on a node, HydroClaw:

1. copies the step's input files to the node, only when the node lacks them or holds another version (size, time, and SHA-256 compared);
2. copies the skill's code once to `<work directory>/.hydroclaw/skills/<id>@<content hash>` and installs its Python packages into `<work directory>/.hydroclaw/runtime/venv` (R steps need `Rscript` and their packages on the node);
3. runs the step, as a Slurm job on a Slurm node, writing into a staging folder;
4. moves the outputs into the study's folder on the node when the step succeeds, and copies back the outputs smaller than the pull limit (50 MB by default). Larger outputs stay on the node with their checksums; a later step on this computer that needs one copies it first.

### Models in containers

A step whose method runs in a published model image runs on a node like any Python step, through the node's container engine. On a Slurm cluster that is usually Apptainer or Singularity.

- **Images.** The image is converted to a `.sif` file the first time and kept in `.hydroclaw/images` inside the node's work folder, so choose project or scratch space as the work folder: images take several gigabytes.
- **Before the job.** On Slurm, HydroClaw fetches and converts the image on the login node before submitting the job, since compute nodes often cannot reach the internet.
- **Modules to load.** Environment modules to load before each step, such as `apptainer/1.3.4`. HydroClaw starts the module system first, since commands over SSH do not run in a login shell.
- **Container engine.** One engine to use on the node; empty means the first one found.
- **GPUs.** When the Slurm request asks for GPUs, they are passed to the container.

Only the step's folder is mounted. Unprivileged Apptainer cannot always turn the network off; the run record says whether it did. [Containers](docker.md) describes how container steps run.

The run record of each step names the node and the Slurm job, the inputs copied there, the number of outputs copied back, and the outputs that stayed on the node with their checksums.

## What a node cannot do

- **Multi-factor authentication.** A cluster that asks for a second factor (for example, Duo) on every SSH connection cannot run plans or Sync, because no one is present to answer.
- **Choosing the hardware.** The method graph does not record which steps need a GPU, large memory, or long run times. You, or the agent when allowed, decide what goes to the node and with which Slurm settings.
- **Node.js skills.** They run on this computer only. The FluxCell flood simulation needs Node.js and, for its GPU solver, WebGPU in a headless browser; it has not been verified on a cluster node.
- **Restricted data.** Inputs are copied to the node. Data under use restrictions belongs only on a node approved for it.

## Sync and the terminal

**Sync** copies the study to its folder on the node (up) or copies `Data`, `Analysis`, and `Reporting` back (down). A file moves only to the side where it is missing or older; a newer copy is never replaced, and Sync waits while a step runs in that study. The terminal opens an SSH session in the work directory. Both are available to you only, never to agents.
