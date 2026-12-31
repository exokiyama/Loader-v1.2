export const STOPALL_COMMANDS = ['stopall'] as const;
export function isStopAllCommand(cmd: string): boolean { return (STOPALL_COMMANDS as readonly string[]).includes(cmd); }
