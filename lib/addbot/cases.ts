export const ADDBOT_COMMANDS = ['addbot'] as const;
export function isAddBotCommand(cmd: string): boolean { return (ADDBOT_COMMANDS as readonly string[]).includes(cmd); }
