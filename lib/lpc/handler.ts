import { extractUserPart, resolveLpcTargets } from '../../src/server/identity.js';
import { isLpcCommand } from './cases.js';

export const MAX_LPC_TARGETS_PER_CALL = Infinity;
export const DEFAULT_LPC_DELAY_MS = 5000;

export interface LpcRuntimeState {
  lastSentByChat: Map<string, number>;
  callTimestamps: number[];
  abortController: AbortController | null;
  activeChatJid: string | null;
  footerCounts: Map<string, number>;
}

export function cancelActiveLpc(state: LpcRuntimeState, chatJid?: string): boolean {
  if (state.abortController && (!chatJid || state.activeChatJid === chatJid)) {
    state.abortController.abort();
    state.abortController = null;
    state.activeChatJid = null;
    return true;
  }
  return false;
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function sendLpcMentionOnce(args: {
  state: LpcRuntimeState;
  chatJid: string;
  msg: any;
  rawTargetArgs: string[];
  isGroup: boolean;
  socket: any;
  isConnected: () => boolean;
  generation: number;
  getGeneration: () => number;
  getSocket: () => any;
  identityStore: any;
  getTemplateLines: () => Promise<string[]>;
  getRandomWatermark: () => string;
  recordSentMessageId: (message: any) => void;
  markStatsDirty: () => void;
  getSessionConfig: () => Promise<any>;
  addLog: (level: 'success' | 'error', message: string) => Promise<void>;
  delayMs?: number;
}): Promise<{
  sent: boolean;
  mentionedJids: string[];
  skippedInvalid: string[];
  skippedUnverified: string[];
  truncatedCount: number;
  error?: string;
  cancelled?: boolean;
}> {
  const {
    state, chatJid, msg, rawTargetArgs, isGroup, socket,
    generation, getGeneration, getSocket, identityStore, getTemplateLines,
    getRandomWatermark, recordSentMessageId, markStatsDirty, getSessionConfig, addLog
  } = args;

  if (!socket || !args.isConnected()) {
    return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, error: 'Session is not connected.' };
  }

  cancelActiveLpc(state);
  const controller = new AbortController();
  state.abortController = controller;
  state.activeChatJid = chatJid;

  const isCurrent = () =>
    !controller.signal.aborted &&
    getGeneration() === generation &&
    getSocket() === socket &&
    args.isConnected();

  try {
    const { targets, invalidTokens, unverifiedTargets } = await resolveLpcTargets(
      msg, rawTargetArgs, identityStore, socket, isGroup ? chatJid : null, controller.signal
    );

    if (!isCurrent()) {
      return { sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified: [], truncatedCount: 0, cancelled: true };
    }

    const verifiedTargets = targets.filter((target: any) => target.verified);
    const skippedUnverified = unverifiedTargets.map((target: any) => `+${target.pn || extractUserPart(target.jid)}`);
    if (verifiedTargets.length === 0) {
      return {
        sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified,
        truncatedCount: 0,
        error: 'No WhatsApp-verified targets found. Unverified numbers cannot be mentioned.'
      };
    }

    const mentionJids = verifiedTargets.map((target: any) => target.jid);
    const mentionsStr = mentionJids.map((jid: string) => `@${extractUserPart(jid)}`).join(' ');
    const initialLines = await getTemplateLines();
    if (initialLines.length === 0) {
      return { sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified, truncatedCount: 0, error: 'lpc.txt is empty.' };
    }

    const loopDelayMs = Math.max(5000, Number(args.delayMs) || DEFAULT_LPC_DELAY_MS);

    const sendSingleIteration = async (): Promise<void> => {
      const lpcTexts = await getTemplateLines();
      if (lpcTexts.length === 0) throw new Error('lpc.txt is empty.');
      const selectedText = lpcTexts[Math.floor(Math.random() * lpcTexts.length)];
      if (!isCurrent()) return;

      const footerCount = (state.footerCounts.get(chatJid) || 0) + 1;
      const sent = await socket.sendMessage(chatJid, {
        text: `${mentionsStr}\n${selectedText}\n\n${getRandomWatermark()}\n乂 ❥ ${footerCount} 父 ✧`,
        mentions: mentionJids
      });
      state.footerCounts.set(chatJid, footerCount);
      recordSentMessageId(sent);

      const current = await getSessionConfig();
      if (current) {
        current.stats = { ...current.stats, replies: (current.stats?.replies || 0) + 1 };
        markStatsDirty();
      }
      await addLog('success', `[LPC] Loop mention #${footerCount} sent to ${mentionJids.length} target(s).`);
    };

    await sendSingleIteration();

    void (async () => {
      try {
        while (isCurrent()) {
          const ok = await sleepWithAbort(loopDelayMs, controller.signal);
          if (!ok || !isCurrent()) break;
          await sendSingleIteration();
        }
      } catch (loopErr: any) {
        if (!controller.signal.aborted) {
          await addLog('error', `[LPC] Loop stopped due to error: ${loopErr?.message || 'unknown error'}`);
        }
      } finally {
        if (state.abortController === controller) {
          state.abortController = null;
          state.activeChatJid = null;
        }
      }
    })();

    return { sent: true, mentionedJids: mentionJids, skippedInvalid: invalidTokens, skippedUnverified, truncatedCount: 0 };
  } catch (err: any) {
    if (state.abortController === controller) {
      state.abortController = null;
      state.activeChatJid = null;
    }
    if (controller.signal.aborted) {
      return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, cancelled: true };
    }
    const errMsg = err?.message || 'Unknown LPC error';
    await addLog('error', `[LPC] Mention failed: ${errMsg}`);
    return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, error: errMsg };
  }
}

export async function handleLpcCommand(c: any): Promise<boolean> {
  if (!isLpcCommand(c.cmd)) return false;
  const action = c.args[1]?.toLowerCase();
  if (action === 'stop') {
    const cancelled = c.cancelActiveLpc(c.chatJid);
    await c.persistActiveLoopsStateForCommand();
    await c.reply(cancelled ? '✅ Active LPC loop stopped.' : 'ℹ️ No active LPC loop in this chat.');
    return true;
  }
  const rawTargetArgs = c.args.slice(1);
  if (rawTargetArgs.length === 0 && !c.msg?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length) {
    await c.reply(`❌ Mention one or more WhatsApp users to start LPC loop.\nStop with: ${c.prefix}lpc stop`);
    return true;
  }
  const result = await c.sendLpcMentionOnce(c.chatJid, c.msg, rawTargetArgs, c.isGroup);
  if (result.cancelled) {
    await c.reply('✅ LPC loop request cancelled.');
    return true;
  }
  if (!result.sent) {
    const notes: string[] = [];
    if (result.skippedInvalid.length > 0) notes.push(`Invalid/unregistered: ${result.skippedInvalid.join(', ')}`);
    if (result.skippedUnverified.length > 0) notes.push(`Unverified (blocked): ${result.skippedUnverified.join(', ')}`);
    const detail = notes.length > 0 ? `\n${notes.join('\n')}` : '';
    await c.reply(`❌ ${result.error || 'LPC loop was not started.'}${detail}`);
    return true;
  }
  const notes: string[] = [
    `🚀 LPC loop started for ${result.mentionedJids.length} target(s) (5s interval). Stop with: ${c.prefix}lpc stop`
  ];
  if (result.skippedInvalid.length > 0) notes.push(`⚠️ Skipped invalid/unregistered target(s): ${result.skippedInvalid.join(', ')}`);
  if (result.skippedUnverified.length > 0) notes.push(`⚠️ Skipped unverified target(s): ${result.skippedUnverified.join(', ')}`);
  await c.reply(notes.join('\n'));
  return true;
}
