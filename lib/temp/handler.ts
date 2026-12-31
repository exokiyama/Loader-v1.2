import { isTempCommand } from './cases.js';

export async function handleTempCommand(c: any): Promise<boolean> {
  if (!isTempCommand(c.cmd)) return false;
  const action = c.args[1]?.toLowerCase();
  const rawAfterPrefix = c.rawCommandText.trimStart().slice(c.prefix.length);
  const afterTempAdd = rawAfterPrefix.slice(4).trimStart().slice(3);
  const rawTempPayload = [' ', '\t', '\r', '\n'].includes(afterTempAdd[0]) ? afterTempAdd.slice(1) : afterTempAdd;
  const quotedMessage = c.msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage
    || c.msg?.message?.imageMessage?.contextInfo?.quotedMessage
    || c.msg?.message?.videoMessage?.contextInfo?.quotedMessage;
  const quotedText = quotedMessage?.conversation
    || quotedMessage?.extendedTextMessage?.text
    || quotedMessage?.imageMessage?.caption
    || quotedMessage?.videoMessage?.caption
    || '';
  const content = action === 'add'
    ? (rawTempPayload.length > 0 ? rawTempPayload : quotedText)
    : c.args.slice(2).join(' ').trim();

  if (action === 'add') {
    if (!content) {
      await c.reply(`❌ Send text after ${c.prefix}temp add or reply to a text message.`);
      return true;
    }
    const { result, total } = await c.appendTempText(content);
    if (!result.ok || result.skipped || result.stale) {
      await c.reply('⚠️ Could not save this session template. Please retry.');
      return true;
    }
    c.invalidateConfigCache();
    await c.reply(`✅ Added template to this session. Total templates: ${total}`);
  } else if (action === 'start') {
    const templates = c.config.tempTexts || [];
    if (templates.length === 0) {
      await c.reply(`❌ Temporary templates list is empty! Please add a template using \`${c.prefix}temp add <text>\`.`);
      return true;
    }
    if (c.hasTempInterval(c.chatJid)) {
      await c.reply('⚠️ Temporary Spammer is already active in this chat.');
      return true;
    }
    if (c.isLifecycleBlocked() || !c.isConnected) {
      await c.reply('⚠️ Session is not active right now. Please retry once connected.');
      return true;
    }
    const delaySec = c.config.delays?.temp || 5;
    c.startTempLoop(c.chatJid, delaySec);
    await c.persistActiveLoopsState();
    await c.reply(`✅ *TEMP SPAM INITIALIZED* - Blasting templates list on every ${delaySec}s in this chat.`);
  } else if (action === 'stop') {
    if (c.stopTempInterval(c.chatJid)) {
      await c.persistActiveLoopsState();
      await c.reply('✅ Stopped temp spammer loop in this chat.');
    } else {
      await c.reply('❌ Temporary Spammer is not active in this chat.');
    }
  } else if (action === 'rm' || action === 'clear') {
    const wipeResult = await c.executeSafeTempWipe();
    if (!wipeResult.ok) {
      await c.reply('⚠️ This session\\'s templates could not be cleared. Existing temp loops were left running; please retry.');
      return true;
    }
    await c.reply('✅ This session\\'s templates cleared and its temp loops stopped.');
  } else {
    await c.reply(`🎯 *Temp Spammer Guide*:\\nUsage: ${c.prefix}temp [add|start|stop|clear]\\nExample: ${c.prefix}temp add Eren is back!`);
  }
  return true;
}
