import { isBlockCommand } from './cases.js';

export async function handleBlockCommand(c: any): Promise<boolean> {
  if (!isBlockCommand(c.cmd)) {
    return false;
  }

  const rawTarget =
    c.extractMentionedJids(c.msg)[0] || c.extractQuotedParticipant(c.msg);

  let phone = c.normalizePhoneNumber(c.args[1] || '');

  if (!phone && rawTarget) {
    const resolved = await c.identityStore.resolveJid(
      rawTarget,
      c.sock,
      c.isGroup ? c.chatJid : null
    );

    phone =
      resolved?.pn ||
      (resolved?.pnJid ? c.extractUserPart(resolved.pnJid) : null);
  }

  if (!phone && c.args[1]) {
    const resolved = await c.identityStore.resolvePhoneNumber(c.args[1], c.sock);

    phone =
      resolved?.pn ||
      (resolved?.pnJid ? c.extractUserPart(resolved.pnJid) : null);
  }

  if (!phone) {
    await c.reply(
      '❌ Mention, reply to a user, or provide a valid WhatsApp number.'
    );
    return true;
  }

  const updated = Array.from(new Set([...(c.config.blocked || []), phone]));
  await c.updateDoc(c.sessionRef, { blocked: updated });
  await c.reply(`✅ Blocked +${phone} from triggering replies.`);

  return true;
}
