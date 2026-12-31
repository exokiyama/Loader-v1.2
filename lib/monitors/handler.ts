import { isMonitorsCommand } from './cases.js';

export async function handleMonitorsCommand(c: any): Promise<boolean> {
  if (!isMonitorsCommand(c.cmd)) {
    return false;
  }

  const monitors = c.config.monitors
    ?.map((number: string, index: number) => `${index + 1}. +${number}`)
    .join('\\n');

  await c.reply(`🎯 *MONITORS LIST*:\\n\\n${monitors || 'None'}`);
  return true;
}
