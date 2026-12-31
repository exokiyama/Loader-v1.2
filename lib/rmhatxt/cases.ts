export const REMOVEHATXT_COMMANDS=['rmhatxt','rmtext'] as const;
export type RemoveHatxtCommand=typeof REMOVEHATXT_COMMANDS[number];
export const isRemoveHatxtCommand=(command:string|undefined):command is RemoveHatxtCommand=>command!==undefined&&(REMOVEHATXT_COMMANDS as readonly string[]).includes(command);
