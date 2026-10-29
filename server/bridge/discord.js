/**
 * Discord for the messaging bridge: a bot that the allow-listed users talk to
 * by direct message (or in a server channel the bot can read). It connects
 * out to Discord's gateway, so this computer needs no public address.
 * Needs the bot's Message Content intent (Discord developer portal → Bot).
 */
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, Client, Events, GatewayIntentBits, Partials,
} from 'discord.js';
import { answerApproval, handleMessage, registerAdapter, setStatus } from './index.js';

const LIMIT = 1990;

/** Split text into Discord-sized messages, at line breaks where possible. */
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

export async function startDiscord({ token, allowedUsers }) {
  const allowed = new Set(allowedUsers.map(String));
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel],
  });

  // chatId: a channel id, or dm:<user id> to open a direct message.
  const channel = async (chatId) => (chatId.startsWith('dm:')
    ? (await client.users.fetch(chatId.slice(3))).createDM()
    : client.channels.fetch(chatId));

  const adapter = {
    async send(chatId, text, files = []) {
      try {
        const ch = await channel(chatId);
        const parts = chunks(text);
        for (let i = 0; i < parts.length; i += 1) {
          const last = i === parts.length - 1;
          await ch.send({ content: parts[i], ...(last && files.length ? { files: files.map((f) => new AttachmentBuilder(f)) } : {}) });
        }
        if (!parts.length && files.length) await ch.send({ files: files.map((f) => new AttachmentBuilder(f)) });
      } catch (e) {
        console.warn('[bridge:discord] send failed:', e.message);
      }
    },
    async askApproval(chatId, { requestId, tool, detail }) {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`allow:${requestId}`).setLabel('Allow').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`deny:${requestId}`).setLabel('Deny').setStyle(ButtonStyle.Danger),
      );
      const ch = await channel(chatId).catch(() => null);
      await ch?.send({ content: `The agent wants to use **${tool}**: \`${detail.slice(0, 300)}\``, components: [row] }).catch(() => {});
    },
    async typing(chatId) {
      (await channel(chatId).catch(() => null))?.sendTyping?.().catch(() => {});
    },
    async stop() { await client.destroy(); },
  };

  client.on(Events.MessageCreate, async (m) => {
    if (m.author.bot || !m.content) return;
    if (!allowed.has(m.author.id)) {
      if (!m.guild) console.warn(`[bridge:discord] ignored a message from ${m.author.tag} (${m.author.id}): not on the allow list`);
      return;
    }
    // In a server, answer only when mentioned or in a DM-like thread with the bot.
    if (m.guild && !m.mentions.has(client.user)) return;
    const text = m.content.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim();
    if (text) handleMessage('discord', m.channelId, text).catch((e) => adapter.send(m.channelId, `⚠️ ${e.message}`));
  });

  client.on(Events.InteractionCreate, async (i) => {
    if (!i.isButton()) return;
    if (!allowed.has(i.user.id)) { await i.reply({ content: 'Not allowed.', ephemeral: true }).catch(() => {}); return; }
    const [action, requestId] = i.customId.split(':');
    answerApproval(requestId, action === 'allow');
    await i.update({ content: `${i.message.content}\n→ ${action === 'allow' ? 'Allowed' : 'Denied'} by ${i.user.username}`, components: [] }).catch(() => {});
  });

  client.once(Events.ClientReady, (c) => setStatus('discord', { connected: true, user: c.user.tag }));
  client.on(Events.Error, (e) => setStatus('discord', { connected: false, error: e.message }));
  registerAdapter('discord', adapter);
  await client.login(token);
}
