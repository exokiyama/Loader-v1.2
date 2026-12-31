export const HX_COMMANDS = ['hx'] as const;
export function isHxCommand(cmd: string): boolean { return (HX_COMMANDS as readonly string[]).includes(cmd); }
