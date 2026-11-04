# Messaging

You can work with a study's agent from Discord, Telegram, Slack or WhatsApp while HydroClaw runs on your computer. Your messages continue the study's session, the same one the app lists, so you can start something at your desk, follow it from your phone, and pick it up again in the app.

## How it works

- A message from you becomes the next prompt in the study's session. The reply comes back when the agent finishes the turn.
- With **Show what it is doing** on, you also get the agent's tool calls every few seconds while it works. With **Show its thinking** on, you get its reasoning when the model provides it (Claude).
- Tools that only read (files, the study state, the method graph) run without asking. Anything that writes files, runs commands, or runs an analysis asks first, with **Allow** and **Deny** buttons in the chat. An unanswered request is declined after about a minute.
- The agent can send you something on its own with its `notify_user` tool: a result, a question, or figures as attachments. Your answer comes back to it as the next message.
- Only the users you list are answered. Messages from anyone else are ignored and logged.

HydroClaw connects out to Discord, Telegram and Slack, so your computer needs no public address. WhatsApp is the exception: Meta delivers its messages to a web address, so it needs a tunnel (see below). Your computer has to be on and running HydroClaw for the agent to work.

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

**Slack**
1. At api.slack.com/apps, create an app. Turn on **Socket Mode** and create an app-level token with the `connections:write` scope (it starts with `xapp-`).
2. Under **OAuth & Permissions**, add the bot scopes `chat:write`, `im:history`, `im:write`, `app_mentions:read` and `files:write`, install the app to your workspace, and copy the **Bot User OAuth Token** (it starts with `xoxb-`).
3. Under **Event Subscriptions**, subscribe to the bot events `message.im` and `app_mention`. Turn on **Interactivity** (for the Allow and Deny buttons) and, under **App Home**, the **Messages Tab**.
4. Your member id: open your Slack profile, then ⋮ → **Copy member ID**.

Message the app directly, or mention it in a channel it was added to. Slack keeps `/` for its own commands, so use `!`.

**WhatsApp**

WhatsApp works through Meta's WhatsApp Cloud API, with a business phone number of its own.
1. At developers.facebook.com, create a Business app and add the WhatsApp product. Copy the **phone number ID** (WhatsApp → API Setup), a permanent access token (a system user in Business Settings with `whatsapp_business_messaging`), and the **app secret** (App settings → Basic).
2. Meta delivers incoming messages to a web address. Run a tunnel to HydroClaw's server port (3100 by default), for example `cloudflared tunnel --url http://localhost:3100` or `ngrok http 3100`.
3. Save the WhatsApp settings in HydroClaw once; it creates a verify token. Under WhatsApp → Configuration in Meta's dashboard, enter the callback URL `https://<your tunnel>/api/bridge/whatsapp/webhook` and that verify token, then subscribe to **messages**.
4. List the phone numbers to answer with their country code, digits only (`15551234567`).

HydroClaw checks Meta's signature on every webhook call, so nothing else can post to it, and it answers nothing while WhatsApp is off. WhatsApp lets a business number reply only within 24 hours of your last message; a notice later than that is not delivered.

Fill in the app's fields and your user ids, tick the app, choose a default study and agent, and select **Save and connect**. **Send a test message** checks the connection.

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

In Telegram and WhatsApp, `/` works as well as `!`.

## Tips

- Messages from your phone are marked as such to the agent, so it keeps its replies short and sends figures with `notify_user`.
- In the app, a turn started from the chat shows in the study's session list like any other.
- Tokens are stored on this computer in `~/.hydroclaw/bridge.json` and are not shown again in Settings.
