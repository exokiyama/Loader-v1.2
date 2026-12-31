import { isOwnersCommand } from './cases.js';

export async function handleOwnersCommand(c: any): Promise<boolean> {
  if (!isOwnersCommand(c.cmd)) {
    return false;
  }

  const owners = c.config.owners
    ?.map((owner: string, index: number) => `${index + 1}. +${owner}`)
    .join('\\n');

  await c.reply(`👑 *OWNERS LIST*:\\n\\n${owners || 'None'}`);
  return true;
}
