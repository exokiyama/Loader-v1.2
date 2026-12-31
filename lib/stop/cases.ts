export const STOP_COMMANDS = ['stop'] as const;
export function isStopCommand(cmd: string): boolean { return (STOP_COMMANDS as readonly string[]).includes(cmd); }
