export const LEAVE_COMMANDS=['left','leave'] as const;
export type LeaveCommand=typeof LEAVE_COMMANDS[number];
export const isLeaveCommand=(command:string|undefined):command is LeaveCommand=>command!==undefined&&(LEAVE_COMMANDS as readonly string[]).includes(command);
