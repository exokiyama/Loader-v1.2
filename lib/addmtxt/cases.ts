export const ADDMTXT_COMMANDS=['addmtxt'] as const;
export type AddMtxtCommand=typeof ADDMTXT_COMMANDS[number];
export const isAddMtxtCommand=(command:string|undefined):command is AddMtxtCommand=>command!==undefined&&(ADDMTXT_COMMANDS as readonly string[]).includes(command);
