export const NUKE_COMMANDS = ['nuke'] as const;

export function isNukeCommand(cmd: string): boolean {
  return (NUKE_COMMANDS as readonly string[]).includes(cmd);
}
