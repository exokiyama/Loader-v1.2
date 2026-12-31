export const REMOVEOWNER_COMMANDS = ["removeowner"] as const;
export function isRemoveownerCommand(command:string):boolean{return (REMOVEOWNER_COMMANDS as readonly string[]).includes(command);}
