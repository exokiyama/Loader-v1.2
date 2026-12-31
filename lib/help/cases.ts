export const HELP_COMMANDS = ['help'] as const;
export type HelpCommand = typeof HELP_COMMANDS[number];
export const isHelpCommand = (command: string | undefined): command is HelpCommand => command !== undefined && (HELP_COMMANDS as readonly string[]).includes(command);
