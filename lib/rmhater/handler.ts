import { isRmHaterCommand } from './cases.js';

export async function handleRmHaterCommand(c: any): Promise<boolean> {
  if (!isRmHaterCommand(c.cmd)) {
    return false;
  }

  const name = c.args.slice(1).join(' ').trim();

  if (!name) {
    await c.reply('❌ Specify hater name.');
    return true;
  }

  const updatedNames = (c.config.haterNames || []).filter(
    (hater: string) => hater !== name
  );

  await c.updateDoc(c.sessionRef, { haterNames: updatedNames });
  await c.reply(`✅ Removed *${name}* from blockers target.`);

  return true;
}
