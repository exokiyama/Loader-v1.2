import { isRmHaterCommand } from './cases.js';
export async function handleRmHaterCommand(c: any): Promise<boolean> {
  if (!isRmHaterCommand(c.cmd)) return false;
  const name = c.args.slice(1).join(' ').trim();
  if (!name) { await c.reply('❌ Specify hater name.'); return true; }
  const updated = (c.config.haterNames || []).filter((h: string) => h !== name);
  await c.updateDoc(c.sessionRef, { haterNames: updated });
  await c.reply(`✅ Removed *${name}* from blockers target.`);
  return true;
}
