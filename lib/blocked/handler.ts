import { isBlockedCommand } from './cases.js';

export async function handleBlockedCommand(c: any): Promise<boolean> {
  if (!isBlockedCommand(c.cmd)) {
    return false;
  }

  const blockedNumbers = c.config.blocked
    ?.map((number: string, index: number) => `${index + 1}. +${number}`)
    .join('\\n');

  await c.reply(`🚫 *BLOCKED LIST*:\\n\\n${blockedNumbers || 'None'}`);
  return true;
}
