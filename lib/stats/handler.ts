import { formatStatsMessage } from '../../src/server/botFormatter.js';
import { isStatsCommand } from './cases.js';

export interface StatsCommandContext {
  sessionName: string;
  sessionId: string;
  prefix: string;
  mode: string;
  isConnected: boolean;
  startMs: number;
  msgs: number;
  replies: number;
  cmds: number;
  ownersCount: number;
  textsCount: number;
  hatersCount: number;
  activeLoops: number;
  replyWithBrandingImage: (caption: string, bodyText?: string) => Promise<void>;
}

export async function handleStatsCommand(
  context: StatsCommandContext,
  command: string = 'stats'
): Promise<boolean> {
  if (!isStatsCommand(command)) return false;

  const { replyWithBrandingImage, ...stats } = context;
  const { caption, body } = formatStatsMessage(stats);
  await replyWithBrandingImage(caption, body);
  return true;
}
