import { isUnmuteCommand } from './cases.js';

export async function handleUnmuteCommand(c: any): Promise<boolean> {
  if (!isUnmuteCommand(c.cmd)) {
    return false;
  }

  if (!c.isGroup) {
    await c.reply('❌ This command must be executed within groups.');
    return true;
  }

  const rawTarget =
    c.extractMentionedJids(c.msg)[0] || c.extractQuotedParticipant(c.msg);

  if (!rawTarget) {
    await c.reply('⚠️ Mention or reply to a user.');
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

  const updated = (c.config.muted || []).filter(
    (number: string) => !c.identityStore.areSameIdentity(number, phone)
  );

  await c.updateDoc(c.sessionRef, { muted: updated });
  await c.reply(`✅ Unmuted @${phone}`, [targetJid]);

  return true;
}
