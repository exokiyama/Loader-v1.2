export const STATS_COMMANDS = ['stats'] as const;

export type StatsCommand = typeof STATS_COMMANDS[number];

export function isStatsCommand(command: string | undefined): command is StatsCommand {
  return command !== undefined && (STATS_COMMANDS as readonly string[]).includes(command);
}
