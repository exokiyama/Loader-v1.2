import { formatHelpMessage } from '../../src/server/botFormatter.js';
import { isHelpCommand } from './cases.js';
export interface HelpCommandContext { prefix: string; topic?: string; maxLpcTargets: number; replyWithBrandingImage: (caption: string, body?: string) => Promise<void>; }
export async function handleHelpCommand(context: HelpCommandContext, command = 'help'): Promise<boolean> {
 if (!isHelpCommand(command)) return false;
 const { caption, body } = formatHelpMessage({ prefix: context.prefix, topic: context.topic, maxLpcTargets: context.maxLpcTargets });
 await context.replyWithBrandingImage(caption, body);
 return true;
}
