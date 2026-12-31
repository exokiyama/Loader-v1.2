export const HATERS_COMMANDS = ['haters'] as const;
export function isHatersCommand(cmd: string): boolean { return (HATERS_COMMANDS as readonly string[]).includes(cmd); }
