import { extractUserPart, resolveLpcTargets } from '../../src/server/identity.js';

export const MAX_LPC_TARGETS_PER_CALL = 5;
export const LPC_COOLDOWN_MS = 30_000;
export const LPC_WINDOW_MS = 10 * 60 * 1000;
export const LPC_MAX_PER_WINDOW = 10;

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

export function reserveLpcRateLimit(
  state: LpcRuntimeState,
  chatJid: string
): { allowed: true } | { allowed: false; retryAfterSec: number; reason: string } {
  const now = Date.now();
  const lastChatSent = state.lastSentByChat.get(chatJid);
  if (lastChatSent !== undefined && now - lastChatSent < LPC_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((LPC_COOLDOWN_MS - (now - lastChatSent)) / 1000);
    return {
      allowed: false,
      retryAfterSec,
      reason: `Per-chat LPC cooldown active. Please wait ${retryAfterSec}s before mentioning again.`
    };
  }

  state.callTimestamps = state.callTimestamps.filter(ts => now - ts < LPC_WINDOW_MS);
  if (state.callTimestamps.length >= LPC_MAX_PER_WINDOW) {
    const oldest = state.callTimestamps[0];
    const retryAfterSec = Math.ceil((LPC_WINDOW_MS - (now - oldest)) / 1000);
    return {
      allowed: false,
      retryAfterSec,
      reason: `Session LPC rate limit reached (${LPC_MAX_PER_WINDOW} mentions per 10 minutes). Try again in ${retryAfterSec}s.`
    };
  }

  state.lastSentByChat.set(chatJid, now);
  state.callTimestamps.push(now);
  return { allowed: true };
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

  const rate = reserveLpcRateLimit(state, chatJid);
  if ('reason' in rate) {
    return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, error: rate.reason };
  }

  cancelActiveLpc(state);
  const controller = new AbortController();
  state.abortController = controller;
  state.activeChatJid = chatJid;

  try {
    const { targets, invalidTokens, unverifiedTargets } = await resolveLpcTargets(
      msg, rawTargetArgs, identityStore, socket, isGroup ? chatJid : null, controller.signal
    );

    const isCurrent = () =>
      !controller.signal.aborted &&
      getGeneration() === generation &&
      getSocket() === socket &&
      args.isConnected();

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

    const cappedTargets = verifiedTargets.slice(0, MAX_LPC_TARGETS_PER_CALL);
    const truncatedCount = Math.max(0, verifiedTargets.length - cappedTargets.length);
    const mentionJids = cappedTargets.map((target: any) => target.jid);
    const mentionsStr = mentionJids.map((jid: string) => `@${extractUserPart(jid)}`).join(' ');
    const lpcTexts = await getTemplateLines();
    if (lpcTexts.length === 0) {
      return { sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified, truncatedCount, error: 'lpc.txt is empty.' };
    }

    const selectedText = lpcTexts[Math.floor(Math.random() * lpcTexts.length)];
    if (!isCurrent()) {
      return { sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified, truncatedCount, cancelled: true };
    }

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
    await addLog('success', `[LPC] Sent one-time mention to ${mentionJids.length} verified target(s).`);
    return { sent: true, mentionedJids: mentionJids, skippedInvalid: invalidTokens, skippedUnverified, truncatedCount };
  } catch (err: any) {
    if (controller.signal.aborted) {
      return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, cancelled: true };
    }
    const errMsg = err?.message || 'Unknown LPC error';
    await addLog('error', `[LPC] One-time mention failed: ${errMsg}`);
    return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, error: errMsg };
  } finally {
    if (state.abortController === controller) {
      state.abortController = null;
      state.activeChatJid = null;
    }
  }
}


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
    const detail = notes.length > 0 ? `\n${notes.join('\n')}` : '';
    await c.reply(`❌ ${result.error || 'LPC mention was not sent.'}${detail}`);
    return true;
  }
  const notes: string[] = [];
  if (result.skippedInvalid.length > 0) notes.push(`⚠️ Skipped invalid/unregistered target(s): ${result.skippedInvalid.join(', ')}`);
  if (result.skippedUnverified.length > 0) notes.push(`⚠️ Skipped unverified target(s): ${result.skippedUnverified.join(', ')}`);
  if (result.truncatedCount > 0) notes.push(`⚠️ Capped at ${c.maxLpcTargetsPerCall} targets (${result.truncatedCount} omitted).`);
  if (notes.length > 0) await c.reply(notes.join('\n'));
  return true;
}
