export const ADDHATER_COMMANDS=['addhater'] as const;
export type AddHaterCommand=typeof ADDHATER_COMMANDS[number];
export const isAddHaterCommand=(command:string|undefined):command is AddHaterCommand=>command!==undefined&&(ADDHATER_COMMANDS as readonly string[]).includes(command);
