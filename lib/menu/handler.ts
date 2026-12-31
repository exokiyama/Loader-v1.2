import { formatMenuMessage } from '../../src/server/botFormatter.js';
import { isMenuCommand } from './cases.js';
export interface MenuCommandContext { prefix: string; sessionName?: string; activeLoops: number; replyWithBrandingImage: (caption: string, body?: string) => Promise<void>; }
export async function handleMenuCommand(context: MenuCommandContext, command = 'menu'): Promise<boolean> {
 if (!isMenuCommand(command)) return false;
 const { caption, body } = formatMenuMessage({ prefix: context.prefix, sessionName: context.sessionName, activeLoops: context.activeLoops });
 await context.replyWithBrandingImage(caption, body);
 return true;
}
