import { isRemoveownerCommand } from './cases.js';

export async function handleRemoveOwnerCommand(c: any): Promise<boolean> {
  if (!isRemoveownerCommand(c.cmd)) {
    return false;
  }

  const phone = c.normalizePhoneNumber(c.args[1] || '');

  if (!phone) {
    await c.reply('❌ Please specify a valid phone number.');
    return true;
  }

  const updatedOwners = (c.config.owners || []).filter(
    (owner: string) => !c.identityStore.areSameIdentity(owner, phone)
  );

  await c.updateDoc(c.sessionRef, { owners: updatedOwners });
  await c.reply(`✅ Removed +${phone} from owner list.`);

  return true;
}
