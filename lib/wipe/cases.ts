export const WIPE_COMMANDS = ['wipe'] as const;
export function isWipeCommand(cmd: string): boolean { return (WIPE_COMMANDS as readonly string[]).includes(cmd); }
