import { isAddownerCommand } from './cases.js';

export async function handleAddOwnerCommand(c: any): Promise<boolean> {
  if (!isAddownerCommand(c.cmd)) {
    return false;
  }

  const mentioned = c.extractMentionedJids(c.msg);
  const quoted = c.extractQuotedParticipant(c.msg);
  const rawTarget = mentioned[0] || quoted;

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

  if (!phone) {
    await c.reply(
      '❌ Mention a WhatsApp user, reply to their message, or provide an international number.'
    );
    return true;
  }

  const currentOwners = Array.isArray(c.config.owners) ? c.config.owners : [];
  const alreadyRegistered = currentOwners.some((owner: string) =>
    c.identityStore.areSameIdentity(owner, phone)
  );
  const updatedOwners = alreadyRegistered
    ? currentOwners
    : [...currentOwners, phone];

  await c.updateDoc(c.sessionRef, { owners: updatedOwners });
  await c.reply(
    alreadyRegistered
      ? `ℹ️ +${phone} is already registered as an owner.`
      : `✅ Added +${phone} to the bot owner registry.`
  );

  return true;
}
