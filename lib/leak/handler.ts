import { isLeakCommand } from './cases.js';

export async function handleLeakCommand(c: any): Promise<boolean> {
  if (!isLeakCommand(c.cmd)) {
    return false;
  }

  const session = c.sessionManager;
  const subCommand = c.args[1]?.toLowerCase();

  if (subCommand === 'start') {
    if (session.leakChats.has(c.chatJid)) {
      await c.reply('⚠️ Leak cascade already running in this chat.');
      return true;
    }

    if (session.isLifecycleBlocked() || !session.isConnected) {
      await c.reply('⚠️ Session is not active right now. Please retry once connected.');
      return true;
    }

    const connectionGeneration = session.connectGeneration;
    const loopGeneration = session.leakLoopGeneration;

    session.leakChats.add(c.chatJid);
    await session.persistActiveLoopsState();

    const canStart =
      session.isConnected &&
      !session.isLifecycleBlocked() &&
      session.connectGeneration === connectionGeneration &&
      session.leakLoopGeneration === loopGeneration &&
      session.leakChats.has(c.chatJid);

    if (!canStart) {
      return true;
    }

    const delaySeconds = c.config.delays?.leak || 30;
    session.startLeakLoop(c.chatJid, delaySeconds);

    await c.reply(
      `✅ *LEAKED IMAGES STARTED* - Dispatching images every ${delaySeconds}s.`
    );
    return true;
  }

  if (subCommand === 'stop') {
    session.leakChats.delete(c.chatJid);

    const timer = session.leakIntervals.get(c.chatJid);
    if (timer) {
      clearInterval(timer);
      session.leakIntervals.delete(c.chatJid);
    }

    await session.persistActiveLoopsState();
    await c.reply('✅ Leak cascade terminated in this chat.');
    return true;
  }

  await c.reply(
    `🖼️ *Leak Command Guide*:\\nUsage: ${c.prefix}leak [start|stop]\\nEdit leak targets and list on the Dashboard!`
  );

  return true;
}
