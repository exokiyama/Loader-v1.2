import { isStopAllCommand } from './cases.js';
export async function handleStopAllCommand(c: any): Promise<boolean> {
  if (!isStopAllCommand(c.cmd)) return false;
  const stopped = c.stopAllLoops();
  const persisted = await c.persistActiveLoopsStateForCommand();
  const parts: string[] = [];
  if (stopped.hax) parts.push('Hax');
  if (stopped.lpc) parts.push('LPC');
  if (stopped.hx) parts.push('HX');
  if (stopped.leak > 0) parts.push(`Leak (${stopped.leak})`);
  if (stopped.ment > 0) parts.push(`Ment (${stopped.ment})`);
  if (stopped.temp > 0) parts.push(`Temp (${stopped.temp})`);
  if (parts.length === 0) {
    await c.reply(persisted ? 'ℹ️ No active loops were running in this session.' : 'ℹ️ No active loops were running in this session, but saved loop state could not be updated.');
    return true;
  }
  const base = `🛡️ Stopped active loops for this session: ${parts.join(', ')}.`;
  await c.reply(persisted ? base : `${base}\n⚠️ Saved loop state could not be persisted; please retry ${c.prefix}stopall.`);
  return true;
}
