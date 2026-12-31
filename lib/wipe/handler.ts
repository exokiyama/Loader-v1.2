import { isWipeCommand } from './cases.js';
export async function handleWipeCommand(c: any): Promise<boolean> {
  if (!isWipeCommand(c.cmd)) return false;
  const result = await c.sessionManager.executeSafeTempWipe();
  if (!result.ok) {
    await c.reply('⚠️ Saved temporary data could not be cleared. Existing temp loops were left running; please retry %wipe.');
    return true;
  }
  await c.reply('✅ Session temporary data wiped. Active temp loops stopped. Credentials, logs, stats, and other sessions were left untouched.');
  return true;
}
