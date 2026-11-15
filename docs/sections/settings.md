# Settings

**Settings** holds everything that is not specific to one study: which model runs the agent, where studies live, what this machine can compute, the machines that can run plan steps, chat access to your studies, and the identity used for study versions. It opens from the header as a dialog; close it with ✕, Escape, or a click outside.

## The tabs

### Agent: which model plans and explains

The providers, in groups:

| Group | Providers |
|---|---|
| Signed-in assistants | Claude Code, Codex, Antigravity (Gemini) |
| Your endpoint or key | OpenAI (API key), Custom endpoint |
| On this machine | Ollama, LM Studio |
| API key in .env | Groq, Together AI, Mistral, Fireworks |

Each provider shows its status (signed in, not installed, not signed in, not set up, or how many models it has) and which one is the default. For a signed-in assistant:

- **Account**: the CLI's version (**Check** looks for updates) and connection status, with **Login** or **Re-login**. Claude can use an Anthropic API key instead of signing in.
- **Permissions**: whether to skip permission prompts, and the allowed and blocked tools. Changes apply from the next agent message.
- **MCP servers**: add, edit, and test the MCP servers the CLI can use (not available for Antigravity).

**Use … by default** makes a ready provider the default for every study; a study that has its own provider shows **Use the default** to return to it. Key-based providers read their key from HydroClaw's `.env` file and need a server restart after it is set. [Agents](../guide/agents.md) describes the providers and the agent's tools.

### Studies: folder and theme

- **Studies folder**: where new studies are created (`~/HydroClaw` by default). **Save** changes it and **Default** restores it. The folder must exist; existing studies stay where they are. Deleted studies are moved to its `.deleted` folder.
- **Theme**: **Light** or **Dark**.

### Environment: what this machine can run

A read-only check of the machine:

- **Runtimes**: Python, R, and Node, with their versions or how to install them.
- **Containers**: the container engine in use and its version; **Engine** chooses one (Automatic, Docker, Podman, Apptainer, Singularity) and **Pass GPUs to containers** gives model containers the GPUs. Each model image the methods use is listed with its publisher, size, the methods that need it, and whether it is on this machine, with **Fetch now** and **Remove**. When no engine works, the section shows how to install Docker Desktop, Docker Engine or Podman, or Apptainer. See [Containers](../guide/docker.md).
- **Documents**: Quarto, Pandoc, and TeX, used to render manuscripts.
- **Data access**: whether the credentials for Copernicus CDS (ERA5), NASA Earthdata, and NOAA Climate Data Online exist. HydroClaw only checks that they exist; it never reads, asks for, or stores them. See [Data](../guide/data.md).

Select **Check again** after you install something.

### Compute: SSH machines and Slurm clusters

The machines on which plan steps can run, shared by every study. **Add Node** takes a name, a type (**Direct GPU** or **Slurm HPC**), the host, port, user name, work directory, and authentication (**SSH agent**, **Key file**, or **Terminal only**), plus two permissions: whether agents may place plan steps on the node, and whether steps may run code an agent wrote or registered. Slurm nodes also take defaults for partition, account, time limit, and GPUs. For steps that run model images, **Modules to load** lists environment modules loaded before each step (such as `apptainer/1.3.4`) and **Container engine** picks the engine on that node. Select a node and **Test connection** to check it. Inside a study, **Workbench** → **Compute** uses the nodes. See [Compute nodes](../guide/compute.md).

### Messaging: Discord, Telegram, Slack, WhatsApp

Work with a study's agent from a chat app. Each app has an on/off switch, its status, setup steps, its tokens, and the user ids (or phone numbers) allowed to use it. Shared settings choose the study for new chats and whether to show what the agent is doing and its thinking. **Save and connect** connects, and **Send a test message** checks it. See [Messaging](../guide/messaging.md).

### Versions: commits and GitHub

- **Name and email on your commits**: the name and email each commit of a study's history is signed with (your global Git configuration). They identify you in the history; they do not sign you in to GitHub.
- **GitHub**: **Connect GitHub** signs in through Git Credential Manager in your browser; HydroClaw does not store the sign-in. Once connected, the section shows the account and a link to its profile, and one button signs your commits with your GitHub name and GitHub's private no-reply address.

Studies are published from their own **Versions** tab. See [Version history and GitHub](../guide/versions.md).

## Where settings are stored

| Setting | Stored in |
|---|---|
| Default and per-study provider | `~/.hydroclaw/agent-preferences.json` |
| Custom and OpenAI endpoints | `~/.hydroclaw/endpoints.json` |
| Keys for Groq, Together AI, Mistral, Fireworks | HydroClaw's `.env` |
| Studies folder | `~/.hydroclaw/project-config.json` |
| Compute nodes | `~/.hydroclaw/compute-node.json` |
| Messaging | `~/.hydroclaw/bridge.json` |
| Commit name and email | HydroClaw's settings database, and your global Git configuration |
| GitHub sign-in | Git Credential Manager (HydroClaw does not store it) |
| Container engine and GPU choice | `~/.hydroclaw/containers.json` |

[Configuration reference](../configuration.md) lists the environment variables.
