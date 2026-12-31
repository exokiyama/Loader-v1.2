import { isSetCommand } from './cases.js';

export async function handleSetCommand(c: any): Promise<boolean> {
  if (!isSetCommand(c.cmd)) {
    return false;
  }

  const subCommand = c.args[1]?.toLowerCase();

  if (subCommand !== 'del') {
    await c.reply(
      `❌ Unknown set sub-command. Usage: ${c.prefix}set del [type] [seconds]`
    );
    return true;
  }

  const type = c.args[2]?.toLowerCase();
  const seconds = Number.parseInt(c.args[3], 10);
  const allowedTypes = ['ment', 'hax', 'lpc', 'leak', 'htr', 'temp', 'hx'];

  if (
    !type ||
    !allowedTypes.includes(type) ||
    !Number.isInteger(seconds) ||
    seconds < 2 ||
    seconds > 3600
  ) {
    await c.reply(
      `❌ Usage: ${c.prefix}set del [ment|hax|lpc|leak|htr|temp|hx] [2-3600 seconds]\\nExample: ${c.prefix}set del hx 30`
    );
    return true;
  }

  const updatedDelays = { ...(c.config.delays || {}), [type]: seconds };

  await c.updateDoc(c.sessionRef, { delays: updatedDelays });
  await c.reply(`✅ Delay for *${type}* is now set to *${seconds}s*!`);

  return true;
}
