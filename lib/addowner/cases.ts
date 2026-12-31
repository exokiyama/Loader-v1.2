export const ADDOWNER_COMMANDS = ["addowner"] as const;
export function isAddownerCommand(command:string):boolean{return (ADDOWNER_COMMANDS as readonly string[]).includes(command);}
