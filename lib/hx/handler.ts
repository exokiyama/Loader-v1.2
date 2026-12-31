import { isHxCommand } from './cases.js';

export async function handleHxCommand(c: any): Promise<boolean> {
  if (!isHxCommand(c.cmd)) return false;
  const action = c.args[1]?.toLowerCase();
  if (action === 'stop') {
    const stopped = c.stopHxLoop(c.chatJid);
    await c.reply(stopped ? '✅ HX loop stopped.' : 'ℹ️ No active HX loop in this chat.');
    return true;
  }

  const alignedCommandText = String(c.rawCommandText || '').trimStart();
  let payload = alignedCommandText.slice(c.prefix.length + 2);
  if (/^[ \\t\\r\\n]/.test(payload)) payload = payload.slice(1);
  if (payload.trim().length === 0) {
    await c.reply(`❌ Usage: ${c.prefix}hx <custom text>\\nStop with: ${c.prefix}hx stop\\nMaximum 5 sends; interval: ${c.prefix}set del hx <seconds>.`);
    return true;
  }
  if (!c.isConnected || !c.sock) {
    await c.reply('❌ HX requires an active WhatsApp connection.');
    return true;
  }
  const started = c.beginHxRun(c.chatJid);
  if (!started.ok) {
    if (started.reason === 'active') await c.reply(`⚠️ An HX loop is already active. Use ${c.prefix}hx stop first.`);
    else await c.reply(`⏳ HX cooldown active. Try again in ${started.waitSeconds}s.`);
    return true;
  }

  const contextInfo = c.msg?.message?.extendedTextMessage?.contextInfo
    || c.msg?.message?.imageMessage?.contextInfo
    || c.msg?.message?.videoMessage?.contextInfo
    || c.msg?.message?.documentMessage?.contextInfo;
  const sourceMentions: string[] = Array.isArray(contextInfo?.mentionedJid)
    ? contextInfo.mentionedJid.map((jid: unknown) => typeof jid === 'string' ? c.normalizeJid(jid) : null).filter((jid: string | null): jid is string => Boolean(jid))
    : [];
  const mentionTokens = Array.from(payload.matchAll(/@(\\d{5,16})/g)).map(match => match[1]);
  const mentions = sourceMentions.filter(jid => {
    const digits = c.extractUserPart(jid).replace(/\\D/g, '');
    return mentionTokens.some((token: string) => digits === token || digits.endsWith(token) || token.endsWith(digits));
  });
  if (mentionTokens.length > 0 && mentions.length === 0) {
    c.stopHxLoop(c.chatJid, false);
    await c.reply('❌ Could not verify the @mention(s). Select users with WhatsApp mention autocomplete and retry.');
    return true;
  }

  const runId = started.runId;
  let sentCount = 0;
  const maxSends = 5;
  const delaySec = Math.min(3600, Math.max(2, Number(c.config.delays?.hx) || 30));
  const isCurrent = () => c.isHxRunCurrent(c.chatJid, runId);
  const sendNext = async (): Promise<void> => {
    if (!isCurrent()) { if (c.isHxRunIdCurrent(runId)) c.stopHxLoop(); return; }
    try {
      sentCount++;
      await c.sendSafe(c.chatJid, { text: `${payload}\\n\\n_乂 ❥ ${sentCount} 父 ✧_`, mentions: mentions.length ? mentions : undefined }, { quoted: c.msg });
      if (!isCurrent()) return;
      await c.addLog('success', `[HX] Custom message sent (${sentCount}/${maxSends}).`);
    } catch (err: any) {
      if (!c.isHxRunIdCurrent(runId)) return;
      await c.addLog('error', `[HX] Send failed: ${err?.message || 'unknown error'}`);
      c.stopHxLoop();
      return;
    }
    if (!isCurrent()) return;
    if (sentCount >= maxSends) { c.stopHxLoop(); return; }
    c.scheduleHxNext(() => { void sendNext(); }, delaySec * 1000);
  };
  await c.reply(`🚀 HX started: maximum 5 sends, ${delaySec}s interval. Use ${c.prefix}hx stop to stop early.`);
  await sendNext();
  return true;
}
