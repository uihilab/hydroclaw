/**
 * Telegram for the messaging bridge, over the Bot API with long polling: the
 * bot asks Telegram for new messages, so this computer needs no public
 * address. Create the bot with @BotFather; a user's id is shown by @userinfobot.
 */
import { openAsBlob } from 'fs';
import path from 'path';
import { answerApproval, handleMessage, registerAdapter, setStatus } from './index.js';

const LIMIT = 4000;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

export async function startTelegram({ token, allowedUsers }) {
  const allowed = new Set(allowedUsers.map(String));
  const api = `https://api.telegram.org/bot${token}`;
  const call = async (method, body) => {
    const r = await fetch(`${api}/${method}`, body instanceof FormData
      ? { method: 'POST', body }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const d = await r.json();
    if (!d.ok) throw new Error(d.description || `Telegram ${method} failed`);
    return d.result;
  };
  // Telegram shows Markdown only with parse_mode, which breaks on stray characters; send plain text.
  const plain = (t) => String(t || '').replace(/\*\*/g, '');

  let stopped = false;
  const adapter = {
    async send(chatId, text, files = []) {
      try {
        const t = plain(text);
        for (let i = 0; i < t.length; i += LIMIT) await call('sendMessage', { chat_id: chatId, text: t.slice(i, i + LIMIT) });
        for (const f of files) {
          const form = new FormData();
          form.append('chat_id', String(chatId));
          form.append(IMAGE.test(f) ? 'photo' : 'document', await openAsBlob(f), path.basename(f));
          await call(IMAGE.test(f) ? 'sendPhoto' : 'sendDocument', form);
        }
      } catch (e) {
        console.warn('[bridge:telegram] send failed:', e.message);
      }
    },
    async askApproval(chatId, { requestId, tool, detail }) {
      await call('sendMessage', {
        chat_id: chatId,
        text: `The agent wants to use ${tool}: ${detail.slice(0, 300)}`,
        reply_markup: { inline_keyboard: [[{ text: 'Allow', callback_data: `allow:${requestId}` }, { text: 'Deny', callback_data: `deny:${requestId}` }]] },
      }).catch((e) => console.warn('[bridge:telegram] approval failed:', e.message));
    },
    async typing(chatId) { await call('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {}); },
    async stop() { stopped = true; },
  };

  const me = await call('getMe');
  setStatus('telegram', { connected: true, user: `@${me.username}` });
  registerAdapter('telegram', adapter);

  (async () => {
    let offset = 0;
    while (!stopped) {
      try {
        const updates = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
        for (const u of updates) {
          offset = u.update_id + 1;
          if (u.callback_query) {
            const q = u.callback_query;
            if (!allowed.has(String(q.from.id))) continue;
            const [action, requestId] = String(q.data || '').split(':');
            answerApproval(requestId, action === 'allow');
            await call('answerCallbackQuery', { callback_query_id: q.id, text: action === 'allow' ? 'Allowed' : 'Denied' }).catch(() => {});
            await call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
            continue;
          }
          const m = u.message;
          if (!m?.text) continue;
          if (!allowed.has(String(m.from.id))) {
            console.warn(`[bridge:telegram] ignored a message from ${m.from.username || m.from.id}: not on the allow list`);
            continue;
          }
          handleMessage('telegram', String(m.chat.id), m.text).catch((e) => adapter.send(m.chat.id, `⚠️ ${e.message}`));
        }
      } catch (e) {
        setStatus('telegram', { connected: false, error: e.message });
        await new Promise((r) => setTimeout(r, 5000));
        if (!stopped) setStatus('telegram', { connected: true, user: `@${me.username}` });
      }
    }
  })();
}
