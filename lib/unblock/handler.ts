import { isUnblockCommand } from './cases.js';

export async function handleUnblockCommand(c: any): Promise<boolean> {
  if (!isUnblockCommand(c.cmd)) {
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

  const updated = (c.config.blocked || []).filter(
    (number: string) => !c.identityStore.areSameIdentity(number, phone)
  );

  await c.updateDoc(c.sessionRef, { blocked: updated });
  await c.reply(`✅ Unblocked +${phone}.`);

  return true;
}
