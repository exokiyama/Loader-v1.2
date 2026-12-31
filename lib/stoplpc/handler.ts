import { isStopLpcCommand } from './cases.js';
export async function handleStopLpcCommand(c: any): Promise<boolean> {
 if(!isStopLpcCommand(c.cmd))return false;
 const cancelled=c.sessionManager.cancelActiveLpc();
 await c.sessionManager.persistActiveLoopsStateForCommand();
 await c.reply(cancelled?'✅ Pending LPC mention cancelled.':'ℹ️ No repeating LPC loop is active (LPC is one-time only).');
 return true;
}
