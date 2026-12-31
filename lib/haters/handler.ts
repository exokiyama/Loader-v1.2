import { isHatersCommand } from './cases.js';

export async function handleHatersCommand(c: any): Promise<boolean> {
  if (!isHatersCommand(c.cmd)) {
    return false;
  }

  const activePrefix = c.config.prefix || '%';
  const names = c.config.haterNames
    ?.map((hater: string, index: number) => `${index + 1}. *${hater}*`)
    .join('\\n');

  const message =
    names ||
    `No haters defined yet. Use ${activePrefix}addhater <name> to add!`;

  await c.reply(`👿 *REGISTERED TARGETED HATERS LIST*:\\n\\n${message}`);

  return true;
}
