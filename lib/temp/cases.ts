export const TEMP_COMMANDS = ['temp'] as const;
export function isTempCommand(cmd: string): boolean { return (TEMP_COMMANDS as readonly string[]).includes(cmd); }
