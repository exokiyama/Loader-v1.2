export const STOPLPC_COMMANDS = ['stoplpc'] as const;
export function isStopLpcCommand(cmd: string): boolean { return (STOPLPC_COMMANDS as readonly string[]).includes(cmd); }
