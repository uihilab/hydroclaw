/**
 * Slack for the messaging bridge, over Socket Mode: HydroClaw opens a
 * WebSocket to Slack and receives events on it, so this computer needs no
 * public address. Allow-listed users message the app directly, or mention it
 * in a channel it has been added to.
 *
 * The Slack app (api.slack.com/apps) needs: Socket Mode on, with an app-level
 * token (xapp-…, scope connections:write); bot scopes chat:write, im:history,
 * im:write, app_mentions:read and files:write; event subscriptions message.im
 * and app_mention; Interactivity on; and App Home → Messages Tab on.
 */
import fs from 'fs/promises';
import path from 'path';
import WebSocket from 'ws';
import { answerApproval, handleMessage, registerAdapter, setStatus } from './index.js';

const API = 'https://slack.com/api';
const LIMIT = 3900;
const RECONNECT_MS = 3000;

/** Split text into Slack-sized messages, at line breaks where possible. */
function chunks(text) {
  const out = [];
  let rest = String(text || '');
  while (rest.length > LIMIT) {
    const cut = rest.lastIndexOf('\n', LIMIT) > LIMIT / 2 ? rest.lastIndexOf('\n', LIMIT) : LIMIT;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, '');
  }
  if (rest) out.push(rest);
  return out;
}

// Slack's mrkdwn marks bold with single asterisks and links as <url|text>.
const mrkdwn = (t) => String(t || '').replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<$2|$1>');

export async function startSlack({ token, appToken, allowedUsers }) {
  const allowed = new Set(allowedUsers);
  const call = async (method, body, auth = token) => {
    const r = await fetch(`${API}/${method}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body || {}),
    });
    const d = await r.json();
    if (!d.ok) throw new Error(`Slack ${method}: ${d.error}`);
    return d;
  };

  // chatId: a conversation id, or dm:<member id> to open a direct message.
  const dms = new Map();
  const channel = async (chatId) => {
    if (!chatId.startsWith('dm:')) return chatId;
    if (!dms.has(chatId)) dms.set(chatId, (await call('conversations.open', { users: chatId.slice(3) })).channel.id);
    return dms.get(chatId);
  };

  async function upload(ch, file) {
    const bytes = await fs.readFile(file);
    const form = new URLSearchParams({ filename: path.basename(file), length: String(bytes.length) });
    const r = await fetch(`${API}/files.getUploadURLExternal`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const u = await r.json();
    if (!u.ok) throw new Error(`Slack files.getUploadURLExternal: ${u.error}`);
    const put = await fetch(u.upload_url, { method: 'POST', body: bytes });
    if (!put.ok) throw new Error(`Slack upload: HTTP ${put.status}`);
    await call('files.completeUploadExternal', { files: [{ id: u.file_id, title: path.basename(file) }], channel_id: ch });
  }

  let stopped = false;
  let socket = null;
  const adapter = {
    async send(chatId, text, files = []) {
      try {
        const ch = await channel(chatId);
        for (const part of chunks(mrkdwn(text))) await call('chat.postMessage', { channel: ch, text: part, unfurl_links: false });
        for (const f of files) await upload(ch, f);
      } catch (e) {
        console.warn('[bridge:slack] send failed:', e.message);
      }
    },
    async askApproval(chatId, { requestId, tool, detail }) {
      const text = `The agent wants to use *${tool}*: \`${detail.slice(0, 300)}\``;
      await call('chat.postMessage', {
        channel: await channel(chatId),
        text,
        blocks: [
          { type: 'section', text: { type: 'mrkdwn', text } },
          { type: 'actions', elements: [
            { type: 'button', action_id: 'allow', value: requestId, style: 'primary', text: { type: 'plain_text', text: 'Allow' } },
            { type: 'button', action_id: 'deny', value: requestId, style: 'danger', text: { type: 'plain_text', text: 'Deny' } },
          ] },
        ],
      }).catch((e) => console.warn('[bridge:slack] approval failed:', e.message));
    },
    async stop() { stopped = true; socket?.close(); },
  };

  const me = await call('auth.test');
  const mention = new RegExp(`<@${me.user_id}>`, 'g');
  const seen = new Set(); // Slack redelivers an event it thinks was not acknowledged.

  function onEvent(event) {
    if (!event || event.bot_id || event.subtype || !event.text) return;
    // Direct messages arrive as message events; in channels, only mentions are answered.
    const direct = event.type === 'message' && event.channel_type === 'im';
    if (!direct && event.type !== 'app_mention') return;
    if (!allowed.has(event.user)) {
      if (direct) console.warn(`[bridge:slack] ignored a message from ${event.user}: not on the allow list`);
      return;
    }
    const text = event.text.replace(mention, '').trim();
    if (text) handleMessage('slack', event.channel, text).catch((e) => adapter.send(event.channel, `⚠️ ${e.message}`));
  }

  async function onAction(p) {
    if (p.type !== 'block_actions') return;
    const a = p.actions?.[0];
    if (!a || !['allow', 'deny'].includes(a.action_id)) return;
    if (!allowed.has(p.user?.id)) return;
    answerApproval(a.value, a.action_id === 'allow');
    const before = p.message?.text || 'Tool request';
    await call('chat.update', { channel: p.channel.id, ts: p.message.ts, text: `${before}\n→ ${a.action_id === 'allow' ? 'Allowed' : 'Denied'} by <@${p.user.id}>`, blocks: [] })
      .catch(() => {});
  }

  async function connect() {
    const { url } = await call('apps.connections.open', {}, appToken);
    socket = new WebSocket(url);
    socket.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.envelope_id) socket.send(JSON.stringify({ envelope_id: m.envelope_id }));
      if (m.type === 'hello') setStatus('slack', { connected: true, user: `${me.user} in ${me.team}` });
      else if (m.type === 'disconnect') socket.close(); // Slack rotates connections; the close handler reconnects.
      else if (m.type === 'events_api') {
        const id = m.payload?.event_id;
        if (id && seen.has(id)) return;
        if (id) { seen.add(id); if (seen.size > 500) seen.delete(seen.values().next().value); }
        onEvent(m.payload?.event);
      } else if (m.type === 'interactive') onAction(m.payload || {}).catch(() => {});
    });
    socket.on('close', () => {
      if (stopped) return;
      setStatus('slack', { connected: false, error: 'reconnecting' });
      reconnect();
    });
    socket.on('error', (e) => setStatus('slack', { connected: false, error: e.message }));
  }
  // Keeps trying while Slack or the network is down.
  const reconnect = () => setTimeout(() => {
    if (!stopped) connect().catch((e) => { setStatus('slack', { connected: false, error: e.message }); reconnect(); });
  }, RECONNECT_MS);

  registerAdapter('slack', adapter);
  await connect();
}
