export const PREFIX_COMMANDS = ['pre'] as const;
export type PrefixCommand = typeof PREFIX_COMMANDS[number];
export const isPrefixCommand = (command:string|undefined):command is PrefixCommand => command !== undefined && (PREFIX_COMMANDS as readonly string[]).includes(command);
