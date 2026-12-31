export const JOIN_COMMANDS = ['join'] as const;
export type JoinCommand = typeof JOIN_COMMANDS[number];
export const isJoinCommand = (command:string|undefined):command is JoinCommand => command !== undefined && (JOIN_COMMANDS as readonly string[]).includes(command);
