export const LPC_COMMANDS = ['lpc'] as const;
export function isLpcCommand(cmd: string): boolean { return (LPC_COMMANDS as readonly string[]).includes(cmd); }
