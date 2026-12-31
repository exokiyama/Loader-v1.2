export const PING_COMMANDS = ['ping'] as const;

export type PingCommand = typeof PING_COMMANDS[number];

export function isPingCommand(command: string | undefined): command is PingCommand {
  return command !== undefined && (PING_COMMANDS as readonly string[]).includes(command);
}
