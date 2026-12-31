export const HAX_COMMANDS = ['hax'] as const;
export function isHaxCommand(cmd: string): boolean { return (HAX_COMMANDS as readonly string[]).includes(cmd); }
