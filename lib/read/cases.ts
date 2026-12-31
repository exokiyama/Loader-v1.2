export const READ_COMMANDS = ["read","autoread"] as const;
export function isReadCommand(command:string):boolean{return (READ_COMMANDS as readonly string[]).includes(command);}
