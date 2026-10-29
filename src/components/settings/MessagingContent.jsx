import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Send } from 'lucide-react';
import { authenticatedFetch } from '../../utils/api';

// Settings → Messaging: work with a study's agent from Discord or Telegram
// (server/bridge). Tokens are stored on this computer and shown masked; only
// the listed user ids are answered.

const APPS = [
  {
    id: 'discord', name: 'Discord',
    how: 'Create an application at discord.com/developers → Bot: copy its token and turn on Message Content Intent. Invite the bot to a server you share, then message it directly. Your user id: Discord Settings → Advanced → Developer Mode, then right-click your name → Copy User ID.',
  },
  {
    id: 'telegram', name: 'Telegram',
    how: 'Message @BotFather, send /newbot and copy the token it gives. Your numeric user id: message @userinfobot. Then open a chat with your bot and press Start.',
  },
];
const PROVIDERS = [['claude', 'Claude Code'], ['codex', 'Codex'], ['gemini', 'Antigravity (Gemini)'], ['openai', 'OpenAI (API key)'], ['openai-compatible', 'Custom endpoint']];
const box = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground';

export default function MessagingContent() {
  const [cfg, setCfg] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => authenticatedFetch('/api/bridge').then((r) => r.json()).then((d) => {
    setCfg({ ...d, discord: { ...d.discord, allowedUsers: d.discord.allowedUsers.join(', ') }, telegram: { ...d.telegram, allowedUsers: d.telegram.allowedUsers.join(', ') } });
  });
  useEffect(() => { load().catch((e) => setMessage({ ok: false, text: e.message })); }, []);
  if (!cfg) return <p className="text-sm text-muted-foreground">{message?.text || 'Loading…'}</p>;

  const set = (app, key) => (e) => setCfg((c) => ({ ...c, [app]: { ...c[app], [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } }));
  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await authenticatedFetch('/api/bridge', { method: 'PUT', body: JSON.stringify({ discord: cfg.discord, telegram: cfg.telegram, defaults: cfg.defaults, show: cfg.show }) });
      const d = await r.json();
      if (d.error) throw new Error(d.error);
      await new Promise((res) => setTimeout(res, 1500));
      await load();
      setMessage({ ok: true, text: 'Saved. Connected apps are listed above.' });
    } catch (e) {
      setMessage({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    const d = await authenticatedFetch('/api/bridge/test', { method: 'POST' }).then((r) => r.json());
    setMessage(d.ok ? { ok: true, text: `Sent a test message to ${d.sent} user(s).` } : { ok: false, text: d.error });
  };

  return (
    <div className="max-w-2xl space-y-6">
      <p className="text-sm text-muted-foreground">
        Work with a study's agent from your phone while HydroClaw runs on this computer. Your messages continue the study's
        session (the same one the app shows); replies come back when the agent finishes, and the agent can send you a figure or
        result and ask for your feedback. Tools that change files or run analyses ask for your approval in the chat. Only the
        user ids listed below are answered.
      </p>

      {APPS.map((app) => {
        const c = cfg[app.id];
        const st = cfg.status?.[app.id];
        return (
          <section key={app.id} className="space-y-3 rounded-lg border border-border p-4">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 font-medium text-foreground">
                <input type="checkbox" checked={!!c.enabled} onChange={set(app.id, 'enabled')} />{app.name}
              </label>
              <span className="text-xs text-muted-foreground">{st ? (st.connected ? `Connected as ${st.user}` : `Not connected: ${st.error}`) : 'Off'}</span>
            </div>
            <p className="text-xs text-muted-foreground">{app.how}</p>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <span className="text-sm text-muted-foreground">Bot token</span>
                <Input type="password" autoComplete="off" value={c.token} onChange={set(app.id, 'token')} placeholder="paste the bot token" />
              </div>
              <div className="space-y-1">
                <span className="text-sm text-muted-foreground">Allowed user ids</span>
                <Input value={c.allowedUsers} onChange={set(app.id, 'allowedUsers')} placeholder="comma-separated" />
              </div>
            </div>
          </section>
        );
      })}

      <section className="grid gap-4 rounded-lg border border-border p-4 md:grid-cols-2">
        <div className="space-y-1">
          <span className="text-sm text-muted-foreground">Study for new chats</span>
          <select className={box} value={cfg.defaults.study} onChange={(e) => setCfg((x) => ({ ...x, defaults: { ...x.defaults, study: e.target.value } }))}>
            <option value="">Choose in the chat (!study)</option>
            {cfg.studies.map((s) => <option key={s.name} value={s.name}>{s.displayName}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <span className="text-sm text-muted-foreground">Agent</span>
          <select className={box} value={cfg.defaults.provider} onChange={(e) => setCfg((x) => ({ ...x, defaults: { ...x.defaults, provider: e.target.value } }))}>
            {PROVIDERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" className="mt-1" checked={!!cfg.show.activity} onChange={(e) => setCfg((x) => ({ ...x, show: { ...x.show, activity: e.target.checked } }))} />
          <span>Show what it is doing<span className="block text-xs text-muted-foreground">Tool calls, every few seconds while it works</span></span>
        </label>
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" className="mt-1" checked={!!cfg.show.thinking} onChange={(e) => setCfg((x) => ({ ...x, show: { ...x.show, thinking: e.target.checked } }))} />
          <span>Show its thinking<span className="block text-xs text-muted-foreground">Reasoning text, when the model provides it (Claude)</span></span>
        </label>
        <p className="text-xs text-muted-foreground md:col-span-2">These are defaults; in a chat, !activity, !thinking, !study and !provider change them for that chat.</p>
      </section>

      <div className="flex items-center gap-2">
        <Button onClick={save} disabled={busy}>Save and connect</Button>
        <Button variant="outline" onClick={test} disabled={busy}><Send className="mr-1 h-4 w-4" />Send a test message</Button>
      </div>
      {message && <p className={`text-sm ${message.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{message.text}</p>}
    </div>
  );
}
