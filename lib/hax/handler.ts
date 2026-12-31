import { isHaxCommand } from './cases.js';

export async function handleHaxCommand(c: any): Promise<boolean> {
  if (!isHaxCommand(c.cmd)) return false;
  const action = c.args[1]?.toLowerCase();
  if (action === 'start') {
    if (c.isHaxRunning()) {
      await c.reply('⚠️ [Hax Alert] Spammer loop already booted and running!');
      return true;
    }
    c.startHaxCommand(c.chatJid);
    await c.persistActiveLoopsStateForCommand();
    c.runHaxSpam(c.chatJid, c.config);
    await c.reply(' *HAX ATTACK BOOTED* - Running hater spam sequences targeting haters list (9s/12s/15s delay).');
  } else if (action === 'stop') {
    c.stopHaxCommandState();
    await c.persistActiveLoopsStateForCommand();
    await c.reply('✅ Hax haters work has been terminated.');
  } else {
    await c.reply(' *Haxtanx Guide*:\\nUsage: `hax start` or `hax stop`\\nManage targets with %addhater <name> and %haters commands.');
  }
  return true;
}
