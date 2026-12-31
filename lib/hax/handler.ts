import { isHaxCommand } from './cases.js';

export async function handleHaxCommand(c: any): Promise<boolean> {
  if (!isHaxCommand(c.cmd)) return false;
  await c.reply('⛔ Hax is disabled in this build.');
  return true;
}
