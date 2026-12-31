export const ADDHATXT_COMMANDS=['addhatxt','addtext'] as const;
export type AddHatxtCommand=typeof ADDHATXT_COMMANDS[number];
export const isAddHatxtCommand=(command:string|undefined):command is AddHatxtCommand=>command!==undefined&&(ADDHATXT_COMMANDS as readonly string[]).includes(command);
