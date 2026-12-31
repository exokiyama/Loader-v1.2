import { isOnlineCommand } from './cases.js';

export async function handleOnlineCommand(c: any): Promise<boolean> {
  if (!isOnlineCommand(c.cmd)) {
    return false;
  }

  const value = c.args[1]?.toLowerCase();

  if (!['on', 'off'].includes(value || '')) {
    await c.reply(`❌ Usage: ${c.prefix}online on|off`);
    return true;
  }

  const enabled = value === 'on';
  const saved = await c.updateDoc(c.sessionRef, { alwaysOnline: enabled });

  if (saved?.ok === false) {
    await c.reply('❌ Could not save the online setting. Please try again.');
    return true;
  }

  if (c.sock && c.isConnected) {
    try {
      await c.sock.sendPresenceUpdate(enabled ? 'available' : 'unavailable');
    } catch (error: any) {
      await c.reply(
        `⚠️ Setting saved, but WhatsApp presence update failed: ${error?.message || 'connection error'}`
      );
      return true;
    }
  }

  await c.reply(
    enabled
      ? '🟢 Always-online presence enabled.'
      : '⚫ Always-online presence disabled.'
  );

  return true;
}
