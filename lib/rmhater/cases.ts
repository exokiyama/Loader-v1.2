export const RMHATER_COMMANDS = ['rmhater'] as const;
export function isRmHaterCommand(cmd: string): boolean { return (RMHATER_COMMANDS as readonly string[]).includes(cmd); }
