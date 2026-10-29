# Messaging

You can work with a study's agent from Discord or Telegram while HydroClaw runs on your computer. Your messages continue the study's session, the same one the app lists, so you can start something at your desk, follow it from your phone, and pick it up again in the app.

## How it works

- A message from you becomes the next prompt in the study's session. The reply comes back when the agent finishes the turn.
- With **Show what it is doing** on, you also get the agent's tool calls every few seconds while it works. With **Show its thinking** on, you get its reasoning when the model provides it (Claude).
- Tools that only read (files, the study state, the method graph) run without asking. Anything that writes files, runs commands, or runs an analysis asks first, with **Allow** and **Deny** buttons in the chat. An unanswered request is declined after about a minute.
- The agent can send you something on its own with its `notify_user` tool: a result, a question, or figures as attachments. Your answer comes back to it as the next message.
- Only the user ids you list are answered. Messages from anyone else are ignored and logged.

HydroClaw connects out to Discord and Telegram, so your computer needs no public address. It has to be on and running HydroClaw for the agent to work.

## Setting it up

Open **Settings** → **Messaging**.

**Discord**
1. At discord.com/developers, create an application, open **Bot**, copy the token, and turn on **Message Content Intent**.
2. Invite the bot to a server you are in (OAuth2 → URL Generator, scope `bot`), then message it directly.
3. Your user id: in Discord, Settings → Advanced → Developer Mode, then right-click your name → Copy User ID.

**Telegram**
1. Message @BotFather, send `/newbot`, and copy the token.
2. Your numeric user id: message @userinfobot.
3. Open a chat with your bot and press **Start**.

Paste the token and your user id, tick the app, choose a default study and agent, and select **Save and connect**. **Send a test message** checks the connection.

WhatsApp is not supported yet: its business APIs deliver messages to a public web address, which a computer at home or in the lab does not have.

## Commands

| Command | What it does |
|---|---|
| `!studies` | List studies, numbered, with their place |
| `!study 2`, `!study potomac` | Switch study, by number or by words of its name or place |
| `!provider claude` | Switch agent: `claude`, `codex`, `gemini` (Antigravity), `openai`, `openai-compatible` |
| `!new` | Start a new session for this study and agent |
| `!stop` | Stop the running turn |
| `!status` | Study, agent, session, and whether it is running |
| `!activity on`, `!thinking off` | Change what you see in this chat |
| `!help` | This list |

In Telegram, `/` works as well as `!`.

## Tips

- Messages from your phone are marked as such to the agent, so it keeps its replies short and sends figures with `notify_user`.
- In the app, a turn started from the chat shows in the study's session list like any other.
- Tokens are stored on this computer in `~/.hydroclaw/bridge.json` and are not shown again in Settings.
