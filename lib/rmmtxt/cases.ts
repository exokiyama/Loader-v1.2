export const RMMTXT_COMMANDS=['rmmtxt'] as const;
export type RemoveMtxtCommand=typeof RMMTXT_COMMANDS[number];
export const isRemoveMtxtCommand=(command:string|undefined):command is RemoveMtxtCommand=>command!==undefined&&(RMMTXT_COMMANDS as readonly string[]).includes(command);
