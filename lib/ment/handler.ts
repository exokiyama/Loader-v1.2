import { isMentCommand } from './cases.js';

export async function handleMentCommand(c: any): Promise<boolean> {
  if (!isMentCommand(c.cmd)) {
    return false;
  }

  const session = c.sessionManager;
  const subCommand = c.args[1]?.toLowerCase();

  if (subCommand === 'start') {
    if (session.mentChats.has(c.chatJid)) {
      await c.reply('⚠️ Mention pings already looping in this chat.');
      return true;
    }

    if (!c.config.mentUsers || c.config.mentUsers.length === 0) {
      await c.reply(
        '❌ Target reference mentions list is empty. Set it via the Web GUI first.'
      );
      return true;
    }

    if (session.isLifecycleBlocked() || !session.isConnected) {
      await c.reply('⚠️ Session is not active right now. Please retry once connected.');
      return true;
    }

    const connectionGeneration = session.connectGeneration;
    const loopGeneration = session.mentLoopGeneration;

    session.mentChats.add(c.chatJid);
    await session.persistActiveLoopsState();

    const canStart =
      session.isConnected &&
      !session.isLifecycleBlocked() &&
      session.connectGeneration === connectionGeneration &&
      session.mentLoopGeneration === loopGeneration &&
      session.mentChats.has(c.chatJid);

    if (!canStart) {
      return true;
    }

    const delaySeconds = c.config.delays?.ment || 10;
    session.startMentLoop(c.chatJid, delaySeconds, c.config);

    await c.reply(
      `✅ *MENT LOOP SECURED* - Triggering target mention every ${delaySeconds}s.`
    );
    return true;
  }

  if (subCommand === 'stop') {
    session.mentChats.delete(c.chatJid);

    const timer = session.mentIntervals.get(c.chatJid);
    if (timer) {
      clearInterval(timer);
      session.mentIntervals.delete(c.chatJid);
    }

    await session.persistActiveLoopsState();
    await c.reply('✅ Ment ping loop halted.');
    return true;
  }

  await c.reply(
    `🎯 *Ment Command Guide*:\\nUsage: ${c.prefix}ment [start|stop]\\nConfigure target list directly in your Cloud UI!`
  );

  return true;
}
