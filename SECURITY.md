# Security constraints and risks

HydroClaw is a single-user application that runs on the researcher's own computer. It starts language-model agents, executes analysis code, retrieves data from public services, and can place analysis steps on remote compute nodes. This document states what HydroClaw protects, what it does not, and the conditions under which it must not be used. Each constraint below is enforced in code unless it is listed under residual risks.

## Trust boundary

The HydroClaw server, the agent command-line tools it starts (Claude Code, Codex, Antigravity, and others), the MCP server through which agents call HydroClaw, and every analysis script run under the same operating-system account. Any process running under that account can read the account's files, including SSH key files, `~/.hydroclaw/`, and the projects. HydroClaw cannot isolate one process of an account from another. The boundary against an agent's own shell commands is the agent tool's sandbox and permission mode, which the user selects in that tool.

HydroClaw does not sandbox analysis code. Compute skills, scripts written by agents, and skills induced from external repositories run with the account's full permissions, on this computer and on compute nodes. The package environments (`compute/.venv`, `compute/.Rlib`) isolate dependencies, not privileges. The script check applied before a runner executes (`server/utils/scriptGuard.js`) refuses fabricated or synthetic data; it is not a security control.

## Network exposure

- The server and the Vite development server bind to `127.0.0.1` by default. Setting `HOST=0.0.0.0` exposes HydroClaw to the network.
- HydroClaw does not provide TLS. Exposure beyond the local machine requires a reverse proxy with TLS and its own authentication, an SSH tunnel, or a VPN, together with `JWT_SECRET` and `API_KEY` in `.env`.
- Requests are accepted only under `localhost`, an IP address, or a host name listed in `HYDROCLAW_ALLOWED_HOSTS`. This blocks DNS-rebinding pages.
- API calls and WebSocket connections from a browser are accepted only from HydroClaw's own pages (`server/utils/originGuard.js`). A page from another site open in the same browser cannot obtain a session or call the API.
- Registration creates the first account only; afterwards `/api/auth/register` is closed.
- HydroClaw is not designed for several users on one server. All sessions act as the single account.
- Platform mode (`VITE_IS_PLATFORM=true`) delegates authentication to the hosting layer and is outside the scope of this document.

## Sessions and tokens

- A browser on the same machine receives a session without signing in (`POST /api/auth/local-session`). The request must arrive on the loopback interface, under a loopback host name, and from HydroClaw's own page.
- Browser sessions expire after 12 hours and are renewed automatically from the local session. Tokens issued by earlier versions, which carried no expiry, are rejected.
- The MCP server uses a separate agent token. It expires after 7 days, is re-minted daily into `~/.hydroclaw/agent-token`, and is read from that file on each call; agent configuration files hold no copy. The agent token is refused by the compute panel's routes (commands, Sync, Slurm jobs) and by every WebSocket, including terminals.
- Session tokens are removed from the server log.
- The signing key is generated per installation (`~/.hydroclaw/jwt-secret`). On Windows, file modes such as 0600 have no effect; these files rely on the access control of the user profile.

## Agents

- Agents act through the `hydroclaw` MCP tools. A run started through the agent token is recorded as started by the agent, whatever the request states.
- Agents may write analysis scripts and register external code as skills. That code runs under the user's account (see Trust boundary). Induced skills are marked "Induced, not yet validated" until they reproduce published values.
- Agents receive no credentials for data services. HydroClaw checks that a credential exists; it never requests, reads, or stores one.

## Compute nodes

Settings → **Compute** registers the SSH machines and Slurm clusters on which plan steps can run, and every study uses them from **Workbench** → **Compute**; [Compute nodes](docs/guide/compute.md) describes how steps run there.

**Authentication.** HydroClaw stores no password and no private key.
- *SSH agent* (recommended): the key, protected by a passphrase, is loaded into the operating system's SSH agent (`ssh-add`). The key file on disk stays encrypted, so a process that reads it does not obtain a usable key. Processes of the same account can still use the agent to authenticate while it holds the key. On Windows, the OpenSSH Authentication Agent service must be enabled.
- *Key file*: HydroClaw stores only the path. Any process of the account, agents included, can read the file. A key used for this purpose should be dedicated to HydroClaw and to that node.
- *Terminal only*: ssh asks for the password in the terminal; plans and Sync are unavailable.
- Passwords saved by earlier versions are deleted from `~/.hydroclaw/compute-node.json` when it is next read.

**Host keys.** The host key is accepted on the first connection and pinned in `known_hosts`; a changed key stops every connection. The first connection should be made by the user with `ssh user@host`, and its fingerprint compared with the one the computing center publishes.

**What an agent may do on a node.** Each node has two switches, both off by default:
- *Agents may place plan steps on this node.* When off, steps run on the node only from a plan the user starts on the Study page.
- *Steps may run code an agent wrote or registered* (runner scripts and induced skills). When off, such steps are refused on the node regardless of who starts the plan.

The Workbench Compute tab's terminal, command box, Sync, and Slurm controls are available to the user only. Figures from agent-written scripts pass the same figure rules on a node as on this computer.

**What is written on the node.** Within the chosen work folder, HydroClaw writes only to `<workDir>/.hydroclaw/` (the Python environment and the skill code, by content hash) and to the project's own folder, which it marks with an identifier and never shares with a folder it did not create. Each step writes to a staging folder; its outputs move into the project folder only when the step succeeds. HydroClaw deletes nothing except staging folders older than seven days.

**Injection.** Host, user, port, and work folder are restricted to plain values when a node is saved. Slurm settings (partition, time, GPUs, CPUs, memory, account) are restricted to plain values whether they come from the node's defaults or from an agent. Job scripts are transferred base64-encoded, and every other value reaches the remote shell quoted.

**Packages.** A step installs its skill's declared Python packages from PyPI into the node's HydroClaw environment. Runner skills may add packages by plain name only. These installations are subject to the same supply-chain risk as any PyPI installation.

**Data.** A step's input files are copied to the node, and outputs smaller than the pull limit (50 MB by default) are copied back; larger outputs remain on the node with their checksums recorded. Data under use restrictions must not be placed on a node unless the node is approved for that data.

**Constraints.**
- Clusters that require multi-factor authentication (for example, Duo) for every SSH connection cannot be used for plans or Sync, because no one is present to answer the prompt.
- On a cluster, nodes must be registered as Slurm so that work runs in jobs. A *Direct* node on a cluster login node would run analyses on the login node, which computing centers generally prohibit.
- Python and R skills run on nodes; Node.js skills run on this computer only. The FluxCell flood simulation requires Node.js and, for the GPU, a WebGPU adapter in a headless browser; it has not been verified on a cluster node and should be expected to fall back to the CPU solver or to fail.
- HydroClaw cannot determine which steps need a GPU, large memory, or long run times. Placement is decided by the user or, when allowed, by the agent.

## Residual risks

These are not addressed by HydroClaw:

1. Processes of the same operating-system account, including an agent's shell, can read HydroClaw's token files and key files and can use the SSH agent. Agent tools should run in their sandboxed or approval modes.
2. Analysis code, whether shipped, agent-written, or induced, runs without a sandbox on this computer and under the user's account on compute nodes.
3. Host keys are trusted on first use unless the user verifies them first.
4. HydroClaw provides no TLS and no multi-user isolation.

## Reporting a vulnerability

Vulnerabilities should be reported privately through the repository's GitHub Security tab (Report a vulnerability), not in public issues.
