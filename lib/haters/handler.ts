import { isHatersCommand } from './cases.js';
export async function handleHatersCommand(c: any): Promise<boolean> {
  if (!isHatersCommand(c.cmd)) return false;
  const activePrefix = c.config.prefix || '%';
  await c.reply(`👿 *REGISTERED TARGETED HATERS LIST*:\n\n` + (c.config.haterNames?.map((h: string, i: number) => `${i + 1}. *${h}*`).join('\n') || `No haters defined yet. Use ${activePrefix}addhater <name> to add!`));
  return true;
}
