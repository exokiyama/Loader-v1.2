import { isStopCommand } from './cases.js';
export async function handleStopCommand(c: any): Promise<boolean> {
 if (!isStopCommand(c.cmd)) return false;
 const target=c.args[1]?.toLowerCase();
 if(target==='hax'){c.sessionManager.stopHaxCommandState();await c.sessionManager.persistActiveLoopsStateForCommand();await c.reply('✅ Hax spam loop has been terminated.');}
 else if(target==='lpc'||target==='all'){const cancelled=c.sessionManager.cancelActiveLpc();await c.sessionManager.persistActiveLoopsStateForCommand();await c.reply(cancelled?'✅ Pending LPC mention cancelled.':'ℹ️ No repeating LPC loop is active (LPC is one-time only).');}
 else {c.sessionManager.stopHaxCommandState();c.sessionManager.cancelActiveLpc();await c.sessionManager.persistActiveLoopsStateForCommand();await c.reply('🛡️ All active background operations successfully stopped.');}
 return true;
}
