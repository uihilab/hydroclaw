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

- **Runtimes**: Python, R, and Node, with their versions or how to install them, and **Containers**: the container engine found (Docker, Podman, Apptainer, or Singularity) and how many model images it holds. See [Containers](../guide/docker.md).
- **Documents**: Quarto, Pandoc, and TeX, used to render manuscripts.
- **Data access**: whether the credentials for Copernicus CDS (ERA5), NASA Earthdata, and NOAA Climate Data Online exist. HydroClaw only checks that they exist; it never reads, asks for, or stores them. See [Data](../guide/data.md).

Select **Check again** after you install something.

### Compute: SSH machines and Slurm clusters

The machines on which plan steps can run, shared by every study. **Add Node** takes a name, a type (**Direct GPU** or **Slurm HPC**), the host, port, user name, work directory, and authentication (**SSH agent**, **Key file**, or **Terminal only**), plus two permissions: whether agents may place plan steps on the node, and whether steps may run code an agent wrote or registered. Slurm nodes also take defaults for partition, account, time limit, and GPUs. Select a node and **Test connection** to check it. Inside a study, **Workbench** → **Compute** uses the nodes. See [Compute nodes](../guide/compute.md).

### Messaging: Discord, Telegram, Slack, WhatsApp

Work with a study's agent from a chat app. Each app has an on/off switch, its status, setup steps, its tokens, and the user ids (or phone numbers) allowed to use it. Shared settings choose the study for new chats and whether to show what the agent is doing and its thinking. **Save and connect** connects, and **Send a test message** checks it. See [Messaging](../guide/messaging.md).

### Versions: identity for study history

The name and email recorded with each version of a study (its Git history). Both are required; **Save Configuration** saves them.

## Where settings are stored

| Setting | Stored in |
|---|---|
| Default and per-study provider | `~/.hydroclaw/agent-preferences.json` |
| Custom and OpenAI endpoints | `~/.hydroclaw/endpoints.json` |
| Keys for Groq, Together AI, Mistral, Fireworks | HydroClaw's `.env` |
| Studies folder | `~/.hydroclaw/project-config.json` |
| Compute nodes | `~/.hydroclaw/compute-node.json` |
| Messaging | `~/.hydroclaw/bridge.json` |
| Version identity | HydroClaw's settings database, and your global Git configuration |

[Configuration reference](../configuration.md) lists the environment variables.
