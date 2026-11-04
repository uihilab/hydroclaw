/**
 * WhatsApp for the messaging bridge, over Meta's WhatsApp Cloud API.
 *
 * Replies go out through the Graph API. Incoming messages come to a webhook,
 * POST /api/bridge/whatsapp/webhook, which Meta must be able to reach: point a
 * tunnel (Cloudflare Tunnel, ngrok) at HydroClaw's server port and give Meta
 * the tunnel's address plus that path, with the verify token from Settings →
 * Messaging. Every delivery is checked against Meta's signature (the app
 * secret), so nothing else can post messages to it.
 *
 * WhatsApp lets a business number send free-form messages only within 24
 * hours of the user's last message; a notice after that is refused by Meta.
 */
import crypto from 'crypto';
import { openAsBlob } from 'fs';
import path from 'path';
import mime from 'mime-types';
import { answerApproval, handleMessage, registerAdapter, setStatus } from './index.js';

const GRAPH = 'https://graph.facebook.com/v23.0';
const LIMIT = 4000;
// WhatsApp shows png and jpeg as pictures; other files go as documents.
const PICTURE = /\.(png|jpe?g)$/i;

// The running connection, read by the webhook.
let active = null;

// WhatsApp marks bold with single asterisks.
const plain = (t) => String(t || '').replace(/\*\*(.+?)\*\*/g, '*$1*');

export async function startWhatsApp({ token, phoneNumberId, appSecret, verifyToken, allowedUsers }) {
  const allowed = new Set(allowedUsers);
  const call = async (pathname, body) => {
    const r = await fetch(`${GRAPH}/${pathname}`, body instanceof FormData
      ? { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body }
      : { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw new Error(`WhatsApp: ${d.error?.message || `HTTP ${r.status}`}`);
    return d;
  };
  const message = (to, payload) => call(`${phoneNumberId}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to, ...payload });

  async function sendFile(to, file) {
    const type = mime.lookup(file) || 'application/octet-stream';
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', type);
    form.append('file', await openAsBlob(file, { type }), path.basename(file));
    const { id } = await call(`${phoneNumberId}/media`, form);
    await message(to, PICTURE.test(file)
      ? { type: 'image', image: { id } }
      : { type: 'document', document: { id, filename: path.basename(file) } });
  }

  const lastIncoming = new Map(); // chat → the user's last message id, for the typing indicator
  const adapter = {
    async send(to, text, files = []) {
      try {
        const t = plain(text);
        for (let i = 0; i < t.length; i += LIMIT) await message(to, { type: 'text', text: { body: t.slice(i, i + LIMIT), preview_url: false } });
        for (const f of files) await sendFile(to, f);
      } catch (e) {
        console.warn('[bridge:whatsapp] send failed:', e.message);
      }
    },
    async askApproval(to, { requestId, tool, detail }) {
      await message(to, {
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: `The agent wants to use ${tool}: ${detail.slice(0, 300)}` },
          action: { buttons: [
            { type: 'reply', reply: { id: `allow:${requestId}`, title: 'Allow' } },
            { type: 'reply', reply: { id: `deny:${requestId}`, title: 'Deny' } },
          ] },
        },
      }).catch((e) => console.warn('[bridge:whatsapp] approval failed:', e.message));
    },
    async typing(to) {
      const id = lastIncoming.get(to);
      if (id) await call(`${phoneNumberId}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: id, typing_indicator: { type: 'text' } }).catch(() => {});
    },
    async stop() { active = null; },
  };

  const seen = new Set(); // Meta redelivers until it gets a 200.
  function onMessage(m) {
    if (!m?.id || seen.has(m.id)) return;
    seen.add(m.id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
    if (!allowed.has(m.from)) {
      console.warn(`[bridge:whatsapp] ignored a message from ${m.from}: not on the allow list`);
      return;
    }
    lastIncoming.set(m.from, m.id);
    const reply = m.interactive?.button_reply?.id;
    if (reply) {
      const [action, requestId] = reply.split(':');
      answerApproval(requestId, action === 'allow');
      return;
    }
    if (m.type !== 'text' || !m.text?.body) {
      adapter.send(m.from, 'Only text messages are read; send your request as text.');
      return;
    }
    handleMessage('whatsapp', m.from, m.text.body).catch((e) => adapter.send(m.from, `⚠️ ${e.message}`));
  }

  const number = await call(`${phoneNumberId}?fields=display_phone_number,verified_name`);
  active = { appSecret, verifyToken, onMessage };
  registerAdapter('whatsapp', adapter);
  setStatus('whatsapp', { connected: true, user: `${number.verified_name || 'WhatsApp'} (${number.display_phone_number})` });
}

// ── Webhook (mounted before the JSON parser and sign-in, with the raw body) ──

/** GET: Meta checks the webhook when it is set up. */
export function verifyWebhook(req, res) {
  if (!active) return res.sendStatus(404);
  if (req.query['hub.mode'] !== 'subscribe' || req.query['hub.verify_token'] !== active.verifyToken) return res.sendStatus(403);
  res.type('text/plain').send(String(req.query['hub.challenge'] || ''));
}

/** POST: messages and delivery statuses, signed with the app secret. */
export function receiveWebhook(req, res) {
  if (!active) return res.sendStatus(404);
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  const given = String(req.get('x-hub-signature-256') || '');
  const expected = `sha256=${crypto.createHmac('sha256', active.appSecret).update(raw).digest('hex')}`;
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    console.warn('[bridge:whatsapp] rejected a webhook call with a wrong signature');
    return res.sendStatus(401);
  }
  res.sendStatus(200);
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      for (const m of v.messages || []) active.onMessage(m);
      for (const s of v.statuses || []) {
        if (s.status !== 'failed') continue;
        const err = s.errors?.[0];
        console.warn(`[bridge:whatsapp] a message to ${s.recipient_id} was not delivered: ${err?.code === 131047
          ? 'more than 24 hours since their last message; WhatsApp allows replies only within 24 hours'
          : err?.title || err?.message || 'unknown error'}`);
      }
    }
  }
}
