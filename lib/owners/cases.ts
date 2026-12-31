export const OWNERS_COMMANDS = ["owners"] as const;
export function isOwnersCommand(command:string):boolean{return (OWNERS_COMMANDS as readonly string[]).includes(command);}
