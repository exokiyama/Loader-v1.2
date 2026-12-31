import { formatPingCard } from '../../src/server/botFormatter.js';
import { isPingCommand } from './cases.js';

export interface PingCommandContext {
  isConnected: boolean;
  sessionName?: string;
  sessionId: string;
  latencyMs: number;
  activeLoops: number;
  mode: string;
  prefix: string;
  replyWithBrandingImage: (caption: string, bodyText?: string) => Promise<void>;
}

export async function handlePingCommand(
  context: PingCommandContext,
  command: string = 'ping'
): Promise<boolean> {
  if (!isPingCommand(command)) return false;

  await context.replyWithBrandingImage(
    formatPingCard({
      isConnected: context.isConnected,
      sessionName: context.sessionName,
      sessionId: context.sessionId,
      latencyMs: context.latencyMs,
      activeLoops: context.activeLoops,
      mode: context.mode,
      prefix: context.prefix
    })
  );

  return true;
}
