import { isLpcCommand } from './cases.js';

export async function handleLpcCommand(c: any): Promise<boolean> {
  if (!isLpcCommand(c.cmd)) return false;
  const action = c.args[1]?.toLowerCase();
  if (action === 'stop') {
    const cancelled = c.cancelActiveLpc();
    await c.persistActiveLoopsStateForCommand();
    await c.reply(cancelled ? '✅ Pending LPC mention cancelled.' : 'ℹ️ No repeating LPC loop is active (LPC is one-time only).');
    return true;
  }
  const rawTargetArgs = c.args.slice(1);
  if (rawTargetArgs.length === 0 && !c.msg?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length) {
    await c.reply('❌ Mention one or more WhatsApp users to send the configured LPC text.');
    return true;
  }
  const result = await c.sendLpcMentionOnce(c.chatJid, c.msg, rawTargetArgs, c.isGroup);
  if (result.cancelled) {
    await c.reply('✅ LPC mention request cancelled.');
    return true;
  }
  if (!result.sent) {
    const notes: string[] = [];
    if (result.skippedInvalid.length > 0) notes.push(`Invalid/unregistered: ${result.skippedInvalid.join(', ')}`);
    if (result.skippedUnverified.length > 0) notes.push(`Unverified (blocked): ${result.skippedUnverified.join(', ')}`);
    const detail = notes.length > 0 ? `\\n${notes.join('\\n')}` : '';
    await c.reply(`❌ ${result.error || 'LPC mention was not sent.'}${detail}`);
    return true;
  }
  const notes: string[] = [];
  if (result.skippedInvalid.length > 0) notes.push(`⚠️ Skipped invalid/unregistered target(s): ${result.skippedInvalid.join(', ')}`);
  if (result.skippedUnverified.length > 0) notes.push(`⚠️ Skipped unverified target(s): ${result.skippedUnverified.join(', ')}`);
  if (result.truncatedCount > 0) notes.push(`⚠️ Capped at ${c.maxLpcTargetsPerCall} targets (${result.truncatedCount} omitted).`);
  if (notes.length > 0) await c.reply(notes.join('\\n'));
  return true;
}
