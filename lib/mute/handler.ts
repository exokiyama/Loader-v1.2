import { isMuteCommand } from './cases.js';

export async function handleMuteCommand(c: any): Promise<boolean> {
  if (!isMuteCommand(c.cmd)) {
    return false;
  }

  if (!c.isGroup) {
    await c.reply('❌ This command must be executed within WhatsApp groups.');
    return true;
  }

  const rawTarget =
    c.extractMentionedJids(c.msg)[0] || c.extractQuotedParticipant(c.msg);

  if (!rawTarget) {
    await c.reply('⚠️ Mention or reply to a user to mute/track.');
    return true;
  }

  const resolved = await c.identityStore.resolveJid(rawTarget, c.sock, c.chatJid);
  const targetJid = resolved?.jid || c.normalizeJid(rawTarget);
  const phone =
    resolved?.pn ||
    (resolved?.pnJid ? c.extractUserPart(resolved.pnJid) : null);

  if (!targetJid || !phone) {
    await c.reply('⚠️ Could not resolve this LID to a verified WhatsApp number.');
    return true;
  }

  const updated = Array.from(new Set([...(c.config.muted || []), phone]));
  await c.updateDoc(c.sessionRef, { muted: updated });
  await c.reply(`✅ Muted @${phone}`, [targetJid]);

  return true;
}
