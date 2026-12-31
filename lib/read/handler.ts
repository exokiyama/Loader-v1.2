import { isReadCommand } from './cases.js';

export async function handleReadCommand(
  c: any,
  command = 'read'
): Promise<boolean> {
  if (!isReadCommand(command)) {
    return false;
  }

  const value = c.args[1]?.toLowerCase();

  if (!['on', 'off'].includes(value || '')) {
    await c.reply(`❌ Usage: ${c.prefix}${c.cmd} on|off`);
    return true;
  }

  const enabled = value === 'on';
  const saved = await c.updateDoc(c.sessionRef, { autoRead: enabled });

  if (saved?.ok === false) {
    await c.reply('❌ Could not save the auto-read setting. Please try again.');
    return true;
  }

  await c.reply(
    enabled
      ? '✅ Incoming messages will be marked as read automatically.'
      : '✅ Automatic message reading disabled.'
  );

  return true;
}
